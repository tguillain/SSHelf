use tauri::{AppHandle, Runtime};

#[cfg(target_os = "macos")]
const OPEN_SETTINGS_EVENT: &str = "open-settings";

#[cfg(target_os = "macos")]
const SETTINGS_ID: &str = "settings";

#[cfg(target_os = "macos")]
struct Labels {
    about: &'static str,
    settings: &'static str,
    services: &'static str,
    hide: &'static str,
    hide_others: &'static str,
    show_all: &'static str,
    quit: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    cut: &'static str,
    copy: &'static str,
    paste: &'static str,
    select_all: &'static str,
    view: &'static str,
    fullscreen: &'static str,
    window: &'static str,
    minimize: &'static str,
    zoom: &'static str,
    close_window: &'static str,
    bring_all_to_front: &'static str,
}

#[cfg(target_os = "macos")]
const ENGLISH: Labels = Labels {
    about: "About SSHelf",
    settings: "Settings…",
    services: "Services",
    hide: "Hide SSHelf",
    hide_others: "Hide Others",
    show_all: "Show All",
    quit: "Quit SSHelf",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    select_all: "Select All",
    view: "View",
    fullscreen: "Enter Full Screen",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    close_window: "Close Window",
    bring_all_to_front: "Bring All to Front",
};

#[cfg(target_os = "macos")]
const FRENCH: Labels = Labels {
    about: "À propos de SSHelf",
    settings: "Réglages…",
    services: "Services",
    hide: "Masquer SSHelf",
    hide_others: "Masquer les autres",
    show_all: "Tout afficher",
    quit: "Quitter SSHelf",
    edit: "Édition",
    undo: "Annuler",
    redo: "Rétablir",
    cut: "Couper",
    copy: "Copier",
    paste: "Coller",
    select_all: "Tout sélectionner",
    view: "Présentation",
    fullscreen: "Passer en mode plein écran",
    window: "Fenêtre",
    minimize: "Placer dans le Dock",
    zoom: "Réduire/agrandir",
    close_window: "Fermer la fenêtre",
    bring_all_to_front: "Tout ramener au premier plan",
};

#[cfg(target_os = "macos")]
fn build<R: Runtime>(app: &AppHandle<R>, locale: &str) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};

    let labels = if locale == "fr" { &FRENCH } else { &ENGLISH };
    let settings = MenuItemBuilder::with_id(SETTINGS_ID, labels.settings)
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "SSHelf")
        .about_with_text(labels.about, None)
        .separator()
        .item(&settings)
        .separator()
        .services_with_text(labels.services)
        .separator()
        .hide_with_text(labels.hide)
        .hide_others_with_text(labels.hide_others)
        .show_all_with_text(labels.show_all)
        .separator()
        .quit_with_text(labels.quit)
        .build()?;
    let edit_menu = SubmenuBuilder::new(app, labels.edit)
        .undo_with_text(labels.undo)
        .redo_with_text(labels.redo)
        .separator()
        .cut_with_text(labels.cut)
        .copy_with_text(labels.copy)
        .paste_with_text(labels.paste)
        .select_all_with_text(labels.select_all)
        .build()?;
    let view_menu = SubmenuBuilder::new(app, labels.view)
        .fullscreen_with_text(labels.fullscreen)
        .build()?;
    let window_menu = SubmenuBuilder::new(app, labels.window)
        .minimize_with_text(labels.minimize)
        .maximize_with_text(labels.zoom)
        .separator()
        .close_window_with_text(labels.close_window)
        .separator()
        .bring_all_to_front_with_text(labels.bring_all_to_front)
        .build()?;
    MenuBuilder::new(app)
        .items(&[&app_menu, &edit_menu, &view_menu, &window_menu])
        .build()
}

#[cfg(target_os = "macos")]
pub fn install<R: Runtime>(app: &AppHandle<R>, locale: &str) -> tauri::Result<()> {
    use tauri::Emitter;

    app.set_menu(build(app, locale)?)?;
    app.on_menu_event(|app, event| {
        if event.id() == SETTINGS_ID {
            let _ = app.emit(OPEN_SETTINGS_EVENT, ());
        }
    });
    Ok(())
}

#[tauri::command]
pub fn set_menu_locale<R: Runtime>(app: AppHandle<R>, locale: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let menu = build(&app, &locale).map_err(|error| error.to_string())?;
        app.set_menu(menu).map_err(|error| error.to_string())?;
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, locale);
    }
    Ok(())
}
