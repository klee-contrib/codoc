package com.kleegroup.codoc;

import com.intellij.ide.ui.LafManagerListener;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.Disposer;
import com.intellij.ui.JBColor;
import com.intellij.ui.jcef.JBCefBrowser;
import com.intellij.ui.jcef.JBCefBrowserBase;
import com.intellij.ui.jcef.JBCefJSQuery;
import org.cef.browser.CefBrowser;
import org.cef.browser.CefFrame;
import org.cef.handler.CefLoadHandlerAdapter;

import javax.swing.JComponent;
import java.util.function.Consumer;

/**
 * Socle JCEF commun aux vues codoc (éditeur visuel, vue Jira, pages de merge) : navigateur, pont page → Java
 * ({@code window.codocBridge}, JBCefJSQuery), {@link #js}, thème de l'IDE. Le navigateur, le pont et l'écouteur de
 * thème sont des enfants Disposer du propriétaire ; celui-ci appelle {@link #close()} dans son {@code dispose()}.
 */
final class CodocBrowser {
    private final JBCefBrowser browser;
    /** Page prête ({@code ready} reçu) : positionné par le propriétaire. */
    boolean ready;
    /** Vue fermée : messages de la page et rafraîchissements encore en file ignorés. */
    volatile boolean disposed;

    /** {@code onJson} : message brut de la page, appelé sur l'EDT si la vue est ouverte. */
    CodocBrowser(Disposable owner, Project project, Consumer<String> onJson) {
        // Page chargée (load) seulement une fois le pont et le load handler en place : aucun message perdu.
        this.browser = JBCefBrowser.createBuilder().build();
        JBCefJSQuery query = JBCefJSQuery.create((JBCefBrowserBase) browser);
        Disposer.register(owner, browser);
        Disposer.register(owner, query);

        query.addHandler(json -> {
            if (!disposed) {
                ApplicationManager.getApplication().invokeLater(() -> onJson.accept(json),
                        o -> disposed || project.isDisposed());
            }
            return null;
        });
        browser.getJBCefClient().addLoadHandler(new CefLoadHandlerAdapter() {
            @Override
            public void onLoadEnd(CefBrowser cef, CefFrame frame, int status) {
                if (!frame.isMain()) return;
                js("window.codocBridge=function(json){" + query.inject("json") + "};"
                        + "window.codocBridgeReady&&window.codocBridgeReady();");
            }
        }, browser.getCefBrowser());
        ApplicationManager.getApplication().getMessageBus().connect(owner)
                .subscribe(LafManagerListener.TOPIC, (LafManagerListener) source -> {
                    if (ready) js("codocHost.init({" + themeOptions() + "})");
                });
    }

    /** Options {@code codocHost.init} du thème : variables CSS de l'IDE et thème sombre ou non. */
    static String themeOptions() {
        return "css:" + Json.quote(ThemeCss.css()) + ",dark:" + !JBColor.isBright();
    }

    void load(String url) {
        browser.loadURL(url);
    }

    void js(String code) {
        if (disposed) return;
        CefBrowser cef = browser.getCefBrowser();
        cef.executeJavaScript(code, cef.getURL(), 0);
    }

    JComponent getComponent() {
        return browser.getComponent();
    }

    /** À appeler au début du {@code dispose()} du propriétaire. */
    void close() {
        disposed = true;
        ready = false;
    }
}
