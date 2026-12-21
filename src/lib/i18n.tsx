import { resolvedLanguage, useAppState } from "./settings";

const en = {
  // navigation
  "nav.capture": "Capture",
  "nav.library": "Library",
  "nav.settings": "Settings",
  "nav.about": "About",
  "common.version": "Version {v}",
  "common.copied": "Copied to clipboard",
  "common.openFolder": "Open folder",
  "common.showInFolder": "Show in folder",
  "common.copy": "Copy",
  "common.edit": "Edit",
  "common.delete": "Delete",
  "common.cancel": "Cancel",
  "common.apply": "Apply",
  "common.reset": "Reset",
  "common.soon": "Soon",

  // home
  "home.title": "New capture",
  "home.subtitle": "Capture anything on screen, mark it up, and it lands on your clipboard.",
  "home.region": "Region",
  "home.regionHint": "Drag to select an area, or click a window. {enter} takes the whole screen.",
  "home.window": "Window",
  "home.windowHint": "Click any window to capture it.",
  "home.video": "Video",
  "home.videoHint": "Record an area of the screen as MP4 or GIF.",
  "home.recent": "Recent",
  "home.library": "Library",
  "home.viewAll": "View all ({n})",
  "home.empty": "No captures yet. Press {key} anywhere to take one.",
  "home.captureFailed": "Capture failed: {e}",

  // update
  "update.available": "Version {v} is available",
  "update.install": "Update now",
  "update.installing": "Installing…",
  "update.downloading": "Downloading… {p}%",
  "update.check": "Check for updates",
  "update.checking": "Checking…",
  "update.upToDate": "You have the latest version.",
  "update.failed": "Could not check for updates: {e}",

  // editor
  "ed.back": "Back",
  "ed.undo": "Undo",
  "ed.redo": "Redo",
  "ed.saving": "Saving…",
  "ed.saved": "Saved",
  "ed.copied": "Copied to clipboard",
  "ed.error": "Could not save",
  "ed.tool.select": "Select & move",
  "ed.tool.arrow": "Arrow",
  "ed.tool.rect": "Rectangle",
  "ed.tool.ellipse": "Ellipse",
  "ed.tool.line": "Line",
  "ed.tool.pen": "Pen",
  "ed.tool.highlight": "Highlighter",
  "ed.tool.text": "Text",
  "ed.tool.callout": "Speech bubble",
  "ed.tool.step": "Step number",
  "ed.tool.blur": "Blur / pixelate",
  "ed.tool.crop": "Crop",
  "ed.insertImage": "Insert image",
  "ed.fromFile": "From file…",
  "ed.fromClipboard": "From clipboard",
  "ed.noClipboardImage": "There is no image on the clipboard",
  "ed.notImage": "This file is not a supported image",
  "ed.cropHint": "Drag to choose the area to keep",
  "ed.typeHere": "Type…",
  "ed.size": "Size {s}",
  "ed.loadFailed": "Could not load the image",
  "ed.bringFront": "Bring to front",

  // overlay
  "ov.help": "Drag to select · click a window · {enter} full screen · {esc} cancel",
  "ov.helpWindow": "Click a window · {enter} full screen · {esc} cancel",

  // settings
  "set.title": "Settings",
  "set.general": "General",
  "set.language": "Language",
  "set.language.system": "System default",
  "set.theme": "Appearance",
  "set.theme.system": "System",
  "set.theme.dark": "Dark",
  "set.theme.light": "Light",
  "set.startup": "Start with Windows",
  "set.startupHint": "Shotwright starts in the tray when you sign in.",
  "set.tray": "Keep running in the tray when closed",
  "set.trayHint": "The capture shortcut keeps working while the window is closed.",
  "set.capture": "Capture",
  "set.hotkey": "Region capture shortcut",
  "set.windowHotkey": "Window capture shortcut",
  "set.off": "Off",
  "set.hotkeyHint": "Click and press the new key combination.",
  "set.hotkeyRecording": "Press keys…",
  "set.hotkeyReset": "Default",
  "set.magnifier": "Show magnifier while selecting",
  "set.afterCapture": "After capturing",
  "set.after.editor": "Open in the editor",
  "set.after.nothing": "Just save it",
  "set.copyAfter": "Copy to clipboard right away",
  "set.autoCopy": "Copy to clipboard after every edit",
  "set.saving": "Saving",
  "set.folder": "Save captures to",
  "set.change": "Change…",
  "set.useDefault": "Use default",
  "set.updates": "Updates",
  "set.checkUpdates": "Check for updates when Shotwright starts",
  "set.saved": "Settings saved",

  // about
  "about.title": "About",
  "about.tagline": "Open-source screenshot & annotation tool",
  "about.website": "Website",
  "about.source": "Source code",
  "about.issues": "Report a problem",
  "about.license": "License",
  "about.licenseText": "Released under the MIT License.",
  "about.builtWith": "Built with",
  "about.by": "Made by Yunus Kaya",
} as const;

export type Key = keyof typeof en;

const tr: Record<Key, string> = {
  "nav.capture": "Yakala",
  "nav.library": "Kütüphane",
  "nav.settings": "Ayarlar",
  "nav.about": "Hakkında",
  "common.version": "Sürüm {v}",
  "common.copied": "Panoya kopyalandı",
  "common.openFolder": "Klasörü aç",
  "common.showInFolder": "Klasörde göster",
  "common.copy": "Kopyala",
  "common.edit": "Düzenle",
  "common.delete": "Sil",
  "common.cancel": "İptal",
  "common.apply": "Uygula",
  "common.reset": "Sıfırla",
  "common.soon": "Yakında",

  "home.title": "Yeni yakalama",
  "home.subtitle": "Ekrandaki her şeyi yakala, üzerinde işaretle; sonuç doğrudan panona gelsin.",
  "home.region": "Alan",
  "home.regionHint": "Sürükleyerek bir alan seç ya da bir pencereye tıkla. {enter} tüm ekranı alır.",
  "home.window": "Pencere",
  "home.windowHint": "Yakalamak için bir pencereye tıkla.",
  "home.video": "Video",
  "home.videoHint": "Ekranın bir alanını MP4 veya GIF olarak kaydet.",
  "home.recent": "Son yakalananlar",
  "home.library": "Kütüphane",
  "home.viewAll": "Tümünü gör ({n})",
  "home.empty": "Henüz yakalama yok. Başlamak için herhangi bir yerde {key} tuşlarına bas.",
  "home.captureFailed": "Yakalama başarısız: {e}",

  "update.available": "{v} sürümü hazır",
  "update.install": "Şimdi güncelle",
  "update.installing": "Kuruluyor…",
  "update.downloading": "İndiriliyor… %{p}",
  "update.check": "Güncellemeleri denetle",
  "update.checking": "Denetleniyor…",
  "update.upToDate": "En son sürümü kullanıyorsun.",
  "update.failed": "Güncellemeler denetlenemedi: {e}",

  "ed.back": "Geri",
  "ed.undo": "Geri al",
  "ed.redo": "Yinele",
  "ed.saving": "Kaydediliyor…",
  "ed.saved": "Kaydedildi",
  "ed.copied": "Panoya kopyalandı",
  "ed.error": "Kaydedilemedi",
  "ed.tool.select": "Seç ve taşı",
  "ed.tool.arrow": "Ok",
  "ed.tool.rect": "Dikdörtgen",
  "ed.tool.ellipse": "Elips",
  "ed.tool.line": "Çizgi",
  "ed.tool.pen": "Kalem",
  "ed.tool.highlight": "Vurgulayıcı",
  "ed.tool.text": "Metin",
  "ed.tool.callout": "Konuşma balonu",
  "ed.tool.step": "Adım numarası",
  "ed.tool.blur": "Bulanıklaştır",
  "ed.tool.crop": "Kırp",
  "ed.insertImage": "Resim ekle",
  "ed.fromFile": "Dosyadan…",
  "ed.fromClipboard": "Panodan",
  "ed.noClipboardImage": "Panoda resim yok",
  "ed.notImage": "Bu dosya desteklenen bir resim değil",
  "ed.cropHint": "Tutmak istediğin alanı sürükleyerek seç",
  "ed.typeHere": "Yaz…",
  "ed.size": "Boyut {s}",
  "ed.loadFailed": "Görüntü yüklenemedi",
  "ed.bringFront": "Öne getir",

  "ov.help": "Seçmek için sürükle · pencereye tıkla · {enter} tüm ekran · {esc} iptal",
  "ov.helpWindow": "Bir pencereye tıkla · {enter} tüm ekran · {esc} iptal",

  "set.title": "Ayarlar",
  "set.general": "Genel",
  "set.language": "Dil",
  "set.language.system": "Sistem varsayılanı",
  "set.theme": "Görünüm",
  "set.theme.system": "Sistem",
  "set.theme.dark": "Koyu",
  "set.theme.light": "Açık",
  "set.startup": "Windows ile başlat",
  "set.startupHint": "Oturum açtığında Shotwright tepside başlar.",
  "set.tray": "Kapatınca tepside çalışmaya devam et",
  "set.trayHint": "Pencere kapalıyken de yakalama kısayolu çalışır.",
  "set.capture": "Yakalama",
  "set.hotkey": "Alan yakalama kısayolu",
  "set.windowHotkey": "Pencere yakalama kısayolu",
  "set.off": "Kapalı",
  "set.hotkeyHint": "Tıkla ve yeni tuş kombinasyonuna bas.",
  "set.hotkeyRecording": "Tuşlara bas…",
  "set.hotkeyReset": "Varsayılan",
  "set.magnifier": "Seçerken büyüteci göster",
  "set.afterCapture": "Yakaladıktan sonra",
  "set.after.editor": "Düzenleyicide aç",
  "set.after.nothing": "Sadece kaydet",
  "set.copyAfter": "Hemen panoya kopyala",
  "set.autoCopy": "Her düzenlemeden sonra panoya kopyala",
  "set.saving": "Kaydetme",
  "set.folder": "Yakalamaların kaydedileceği yer",
  "set.change": "Değiştir…",
  "set.useDefault": "Varsayılanı kullan",
  "set.updates": "Güncellemeler",
  "set.checkUpdates": "Shotwright açılırken güncellemeleri denetle",
  "set.saved": "Ayarlar kaydedildi",

  "about.title": "Hakkında",
  "about.tagline": "Açık kaynaklı ekran görüntüsü ve işaretleme aracı",
  "about.website": "Web sitesi",
  "about.source": "Kaynak kodu",
  "about.issues": "Sorun bildir",
  "about.license": "Lisans",
  "about.licenseText": "MIT Lisansı ile yayınlanmıştır.",
  "about.builtWith": "Kullanılan teknolojiler",
  "about.by": "Yunus Kaya tarafından geliştirildi",
};

const dictionaries = { en, tr };

export type T = (key: Key, vars?: Record<string, string | number>) => string;

function translate(lang: "en" | "tr", key: Key, vars?: Record<string, string | number>) {
  let s: string = dictionaries[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Translation function for the current language; re-renders when it changes. */
export function useT(): T {
  const lang = resolvedLanguage(useAppState());
  return (key, vars) => translate(lang, key, vars);
}

/**
 * Splits a translated string around `{placeholders}` so React nodes (like
 * <kbd>) can be put in their place.
 */
export function withNodes(text: string, nodes: Record<string, React.ReactNode>): React.ReactNode[] {
  return text.split(/(\{\w+\})/).map((part, i) => {
    const m = part.match(/^\{(\w+)\}$/);
    return m && m[1] in nodes ? <span key={i}>{nodes[m[1]]}</span> : part;
  });
}
