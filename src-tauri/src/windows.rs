//! The windows of the macOS app: real Liquid Glass inside the pages, and the system's window corners.
//! Elsewhere, the main window comes from the configuration and the settings are a sheet.

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2::{msg_send, sel, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSColor, NSToolbar, NSWindow, NSWindowToolbarStyle};
    use objc2_foundation::{NSObjectProtocol, NSString};
    use objc2_web_kit::WKWebViewConfiguration;
    use tauri::utils::config::WindowEffectsConfig;
    use tauri::window::{Effect, EffectState};
    use tauri::{
        AppHandle, Emitter, Manager, Runtime, TitleBarStyle, WebviewUrl, WebviewWindow,
        WebviewWindowBuilder, WindowEvent,
    };

    pub const SETTINGS: &str = "settings";
    const SETTINGS_WIDTH: f64 = 620.0;

    /// Pages can then use the system's glass (`-apple-visual-effect`). WebKit keeps this option
    /// private: without it, the styles fall back to a plain blur.
    fn configuration(mtm: MainThreadMarker) -> Retained<WKWebViewConfiguration> {
        let configuration = unsafe { WKWebViewConfiguration::new(mtm) };
        let preferences = unsafe { configuration.preferences() };
        if preferences.respondsToSelector(sel!(_setUseSystemAppearance:)) {
            let _: () = unsafe { msg_send![&preferences, _setUseSystemAppearance: true] };
        }
        configuration
    }

    fn effects() -> WindowEffectsConfig {
        WindowEffectsConfig {
            effects: vec![Effect::UnderWindowBackground],
            state: Some(EffectState::FollowsWindowActiveState),
            radius: None,
            color: None,
            ..Default::default()
        }
    }

    /// macOS leaves room around the window buttons when there is a toolbar. This one stays empty:
    /// the page draws its own buttons.
    fn dress<R: Runtime>(window: &WebviewWindow<R>, style: NSWindowToolbarStyle) {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let Ok(pointer) = window.ns_window() else {
            return;
        };
        let native = unsafe { &*pointer.cast::<NSWindow>() };
        let toolbar = NSToolbar::initWithIdentifier(
            NSToolbar::alloc(mtm),
            &NSString::from_str(window.label()),
        );
        native.setToolbar(Some(&toolbar));
        native.setToolbarStyle(style);
        use_system_corners(native);
    }

    /// A see-through window gets plain round corners. With the usual background, macOS gives it
    /// the same ones as any other window, and the material above still lets the desktop through.
    fn use_system_corners(native: &NSWindow) {
        native.setBackgroundColor(Some(&NSColor::windowBackgroundColor()));
        native.setOpaque(true);
    }

    /// In full screen, an empty toolbar would cover the top of the page.
    fn show_toolbar<R: Runtime>(window: &WebviewWindow<R>, is_shown: bool) {
        let Ok(pointer) = window.ns_window() else {
            return;
        };
        let native = unsafe { &*pointer.cast::<NSWindow>() };
        if let Some(toolbar) = native.toolbar() {
            if toolbar.isVisible() != is_shown {
                toolbar.setVisible(is_shown);
            }
        }
    }

    pub fn open_main<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
        let mtm = MainThreadMarker::new().expect("windows are created on the main thread");
        let window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?
            .with_webview_configuration(configuration(mtm))
            .transparent(true)
            .effects(effects())
            .build()?;
        dress(&window, NSWindowToolbarStyle::Unified);
        let watched = window.clone();
        window.on_window_event(move |event| match event {
            WindowEvent::Resized(_) => {
                show_toolbar(&watched, !watched.is_fullscreen().unwrap_or(false));
            }
            // Settings are nothing without the window that applies them.
            WindowEvent::Destroyed => {
                if let Some(settings) = watched.get_webview_window(SETTINGS) {
                    let _ = settings.close();
                }
            }
            _ => {}
        });
        Ok(())
    }

    pub fn open_settings<R: Runtime>(
        app: &AppHandle<R>,
        tab: &str,
        title: &str,
    ) -> tauri::Result<()> {
        if let Some(window) = app.get_webview_window(SETTINGS) {
            window.emit_to(SETTINGS, "settings-tab", tab)?;
            window.show()?;
            return window.set_focus();
        }
        let mtm = MainThreadMarker::new().expect("windows are created on the main thread");
        let tab: String = tab.chars().filter(char::is_ascii_alphabetic).collect();
        let window = WebviewWindowBuilder::new(
            app,
            SETTINGS,
            WebviewUrl::App(format!("index.html?settings={tab}").into()),
        )
        .title(title)
        .inner_size(SETTINGS_WIDTH, 360.0)
        .center()
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .with_webview_configuration(configuration(mtm))
        .transparent(true)
        .effects(effects())
        .visible(false)
        .build()?;
        dress(&window, NSWindowToolbarStyle::Unified);
        Ok(())
    }
}

#[cfg(target_os = "macos")]
pub use mac::open_main;

#[tauri::command]
pub fn open_settings_window<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    tab: String,
    title: String,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        mac::open_settings(&app, &tab, &title).map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, tab, title);
        Err("The settings are a sheet of the main window here".into())
    }
}
