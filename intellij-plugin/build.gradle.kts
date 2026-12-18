// Plugin IntelliJ « Codoc Klee » : éditeur visuel des fichiers Markdown codoc (JCEF).
// La page (dist/webview.js, CSS) est produite par l'extension VS Code : `npm run build:jetbrains` dans
// ../vscode-extension, appelé automatiquement par la tâche `webview` ci-dessous.
plugins {
    java
    id("org.jetbrains.intellij.platform") version "2.10.4"
}

group = "com.kleegroup.codoc"
// Version alignée sur l'extension VS Code / Kiro : une seule source, vscode-extension/package.json.
@Suppress("UNCHECKED_CAST")
version = (groovy.json.JsonSlurper().parse(file("../vscode-extension/package.json")) as Map<String, Any>)["version"] as String

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        // IDE installé si `localIde` est défini (hors dépôt), sinon téléchargé (CI).
        val localIde = providers.gradleProperty("localIde").orNull
        if (localIde != null) local(localIde) else intellijIdea(providers.gradleProperty("platformVersion"))
        bundledPlugin("com.intellij.modules.jcef") // JCEF est un plugin à part depuis 2026.x
        // codoc.yaml : schéma JSON (complétion, doc, validation) et coloration ; dépendances optionnelles.
        bundledPlugin("com.intellij.modules.json")
        bundledPlugin("org.jetbrains.plugins.yaml")
    }
}

java {
    toolchain { languageVersion = JavaLanguageVersion.of(25) }
}

tasks.withType<JavaCompile>().configureEach {
    options.release = 21
    options.encoding = "UTF-8"
}

intellijPlatform {
    buildSearchableOptions = false
    pluginConfiguration {
        ideaVersion {
            sinceBuild = "262"
            untilBuild = provider { null }
        }
    }
    // Vérification de compatibilité (Plugin Verifier) contre les IDE recommandés : `./gradlew verifyPlugin`.
    // Télécharge plusieurs IDE au premier lancement.
    pluginVerification {
        ides { recommended() }
    }
    // Pas de signature ni de publication Marketplace : le zip est distribué par les Releases GitHub
    // (updatePlugins.xml, workflow release-extensions.yml).
}

// Page de l'éditeur : bundle JS + CSS de l'extension VS Code, copiés dans les ressources du plugin.
val extensionDir = layout.projectDirectory.dir("../vscode-extension")
val webviewOut = layout.buildDirectory.dir("generated/webview")

fun npm(vararg args: String) =
    if (System.getProperty("os.name").startsWith("Windows")) listOf("cmd", "/c", "npm", *args) else listOf("npm", *args)

// Dépendances de l'extension (esbuild, markdown-it…), installées depuis le lockfile ; relancé quand il change.
val npmCi by tasks.registering(Exec::class) {
    workingDir = extensionDir.asFile
    commandLine(npm("ci", "--no-audit", "--no-fund"))
    inputs.file(extensionDir.file("package-lock.json"))
    outputs.file(extensionDir.file("node_modules/.package-lock.json"))
}

val npmBuild by tasks.registering(Exec::class) {
    dependsOn(npmCi)
    workingDir = extensionDir.asFile
    commandLine(npm("run", "build:jetbrains"))
    inputs.dir(extensionDir.dir("src"))
    inputs.file(extensionDir.file("package.json"))
    // La page importe aussi du code du CLI (conversion, config) : tout `src/` du CLI.
    inputs.dir(layout.projectDirectory.dir("../src"))
    outputs.file(extensionDir.file("dist/jetbrains/webview.js"))
    outputs.file(extensionDir.file("dist/jetbrains/jira-webview.js"))
    outputs.file(extensionDir.file("dist/jetbrains/merge-webview.js"))
    outputs.file(extensionDir.file("dist/jetbrains/merge-list-webview.js"))
    // Moteurs de diagrammes copiés à côté de webview.js (scripts/copy-diagram-libs.mjs).
    inputs.file(layout.projectDirectory.file("../assets/drawio-viewer/viewer-static.min.js"))
    outputs.file(extensionDir.file("dist/jetbrains/mermaid.js"))
    outputs.file(extensionDir.file("dist/jetbrains/drawio-viewer.js"))
    outputs.file(extensionDir.file("dist/jetbrains/swagger-ui.js"))
    outputs.file(extensionDir.file("dist/jetbrains/swagger-ui.css"))
    outputs.file(extensionDir.file("dist/jetbrains/codoc.schema.json"))
}

val webview by tasks.registering(Copy::class) {
    dependsOn(npmBuild)
    into(webviewOut)
    into("codoc-webview") {
        from(extensionDir.file("dist/jetbrains/webview.js"))
        from(extensionDir.file("dist/jetbrains/jira-webview.js"))
        from(extensionDir.file("dist/jetbrains/merge-webview.js"))
        from(extensionDir.file("dist/jetbrains/merge-list-webview.js"))
        from(extensionDir.file("dist/jetbrains/mermaid.js"))
        from(extensionDir.file("dist/jetbrains/drawio-viewer.js"))
        from(extensionDir.file("dist/jetbrains/swagger-ui.js"))
        from(extensionDir.file("dist/jetbrains/swagger-ui.css"))
        from(extensionDir.dir("media")) { include("codoc-preview.css", "codoc-editor.css", "codoc-jira.css", "codoc-merge.css") }
    }
    // Schéma JSON de codoc.yaml (scripts/generate-schema.ts), servi par CodocSchemaProviderFactory.
    into("schemas") { from(extensionDir.file("dist/jetbrains/codoc.schema.json")) }
}

sourceSets.main { resources.srcDir(webview.map { webviewOut.get() }) }
