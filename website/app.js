// Shotwright website: language switch and live numbers from GitHub.
(function () {
  var REPO = "yunuskayax/shotwright";

  var TR = {
    "nav.features": "Özellikler",
    "nav.how": "Nasıl çalışır",
    "nav.download": "İndir",
    "nav.faq": "SSS",
    "hero.pill": "Yeni",
    "hero.pillText": "MP4 ve GIF olarak ekran kaydı",
    "hero.t1": "Yakala.",
    "hero.t2": "İşaretle.",
    "hero.t3": "Yapıştır.",
    "hero.lead":
      "Shotwright, Windows için ücretsiz ve açık kaynaklı bir ekran görüntüsü aracı. Ekranın istediğin kısmını seç; ok, konuşma balonu, adım numarası ve bulanıklaştırma ekle. Sonuç zaten panonda.",
    "hero.download": "Windows için indir",
    "hero.source": "GitHub'da kaynak kodu",
    "stats.downloads": "İndirme",
    "stats.stars": "GitHub yıldızı",
    "stats.version": "Son sürüm",
    "stats.price": "Fiyat",
    "stats.free": "Ücretsiz",
    "features.eyebrow": "Özellikler",
    "features.title": "Bir şeyi resimle anlatmak için gereken her şey",
    "features.lead": "Hızlı bir hata bildirimi için yeterince hızlı, dokümantasyon için yeterince eksiksiz.",
    "f.capture.t": "Alan ya da pencere, piksel hassasiyetinde",
    "f.capture.d": "Bir alanı sürükleyerek seç ya da bir pencereye tıkla. Seçerken ekran donar; büyüteç, kılavuz çizgiler ve canlı boyut gösterilir. Birden çok monitörde ve ölçeklemede doğru çalışır.",
    "f.scroll.t": "Kaydırmalı yakalama",
    "f.scroll.d": "Bir sayfayı, sohbeti ya da belgeyi seç; Shotwright kendisi kaydırsın ve hepsini tek uzun bir görüntüde birleştirsin. Sabit başlıklar bir kez görünür.",
    "f.ocr.t": "Her yerden yazı kopyala",
    "f.ocr.d": "Herhangi bir alanı seç, bir resim ya da durdurulmuş bir video bile olsa yazısı panona gelsin. Windows'un yerleşik OCR'ını kullanır, Türkçe dahil.",
    "f.video.t": "Ekran kaydı",
    "f.video.d": "Bir alanı ya da pencereyi sistem sesi ve mikrofonla MP4 olarak ya da GIF olarak kaydet. İstediğin an duraklat ve devam et, sonra baştan ve sondan kaliteyi bozmadan kırp.",
    "f.editor.t": "Gerçek bir düzenleyici",
    "f.editor.d": "Ok, dikdörtgen, elips, çizgi, kalem, vurgulayıcı, metin ve kırpma. Her şeyi taşı, boyutlandır, rengini değiştir, geri al.",
    "f.bubbles.t": "Konuşma balonları ve adımlar",
    "f.bubbles.d": "Kuyruğu sürüklenebilen balonlarla bir şeyi işaret et, rehberindeki adımları otomatik numaralandır.",
    "f.blur.t": "Gizli olanı sakla",
    "f.blur.d": "Paylaşmadan önce e-postaları, isimleri ve anahtarları pikselleştir. Bloklar, alttaki yazı geri okunamayacak kadar büyük.",
    "f.clip.t": "Her zaman panonda",
    "f.clip.d": "Her yakalama ve sonrasındaki her düzenleme otomatik kopyalanır. Slack'e, Jira'ya ya da bir e-postaya geç ve yapıştır.",
    "f.images.t": "Resimleri birleştir",
    "f.images.d": "Bir logo, ikon ya da başka bir ekran görüntüsünü dosyadan ya da Ctrl+V ile doğrudan panodan ekle.",
    "f.hotkey.t": "Bir kısayol uzağında",
    "f.hotkey.d": "Her yerden Ctrl + PrtSc ya da kendi kısayolun. Shotwright tepside sessizce bekler, Windows ile birlikte başlayabilir.",
    "f.edit.t": "Sonra da kayıpsız düzenle",
    "f.edit.d": "Orijinal görüntü ve işaretlemeler ayrı tutulur; bir yakalamayı yeniden açıp her oku hâlâ taşıyabilir ya da silebilirsin.",
    "f.open.t": "Açık kaynak, hesap yok",
    "f.open.d": "MIT lisanslı, kayıt yok, takip yok. Yakalamaların bilgisayarında kalır. Güncellemeler kendiliğinden kurulur.",
    "how.eyebrow": "Nasıl çalışır",
    "how.title": "Ekrandan mesaja saniyeler içinde",
    "how.1.t": "Seç",
    "how.1.d": "Ctrl + PrtSc'ye bas; istediğin yeri sürükleyerek seç ya da bir pencereye tıkla. Tüm ekran için Enter'a bas.",
    "how.2.t": "İşaretle",
    "how.2.d": "Düzenleyici hemen açılır. Ok, balon, adım ya da bulanıklaştırmayı tek tuşla ekle.",
    "how.3.t": "İstediğin yere yapıştır",
    "how.3.d": "Görüntü zaten panonda ve kütüphanende kayıtlı. İhtiyacın olan yere yapıştır.",
    "custom.eyebrow": "Sana göre ayarla",
    "custom.title": "Senin çalışma şekline uyar",
    "custom.1": "Sistem diline göre Türkçe ya da İngilizce",
    "custom.2": "Windows'u izleyen açık ve koyu tema ya da kendi seçimin",
    "custom.3": "Kendi yakalama kısayolunu ve kayıt klasörünü seç",
    "custom.4": "Yakaladıktan sonra düzenleyiciyi aç ya da sadece kaydet ve kopyala",
    "custom.5": "Windows ile başlat ve tepside çalışmaya devam et",
    "custom.6": "GitHub Releases'tan imzalı, otomatik güncellemeler",
    "keys.eyebrow": "Önce klavye",
    "keys.title": "Her araç tek tuş uzağında",
    "keys.arrow": "Ok",
    "keys.rect": "Dikdörtgen",
    "keys.ellipse": "Elips",
    "keys.text": "Metin",
    "keys.bubble": "Konuşma balonu",
    "keys.step": "Adım numarası",
    "keys.highlight": "Vurgulayıcı",
    "keys.blur": "Bulanıklaştır",
    "keys.crop": "Kırp",
    "keys.paste": "Resim yapıştır",
    "keys.undo": "Geri al",
    "keys.copy": "Sonucu kopyala",
    "dl.title": "Shotwright'ı edin",
    "dl.lead": "Sonsuza dek ücretsiz. Hesap yok, reklam yok, takip yok.",
    "dl.version": "son sürüm",
    "dl.released": "yayın tarihi",
    "dl.downloads": "indirme",
    "dl.smartscreen":
      "Windows SmartScreen uyarı verirse “Ek bilgi” → “Yine de çalıştır” seçeneğini kullan. Kurulum dosyası henüz kod imzalı değil.",
    "dl.all": "Tüm sürümler ve sürüm notları",
    "dl.soon": "macOS ve Linux: planlanıyor",
    "faq.eyebrow": "SSS",
    "faq.title": "Sorular",
    "faq.1.q": "Shotwright gerçekten ücretsiz mi?",
    "faq.1.a": "Evet. MIT Lisansı ile açık kaynak: evde ve işte ücretsiz kullanılır; deneme süresi ya da ücretli sürümü yok.",
    "faq.2.q": "Yakalamalarım nereye kaydediliyor?",
    "faq.2.a": "Varsayılan olarak Resimler\\Shotwright klasörüne; Ayarlar'dan başka bir klasör seçebilirsin. Hiçbir şey bir yere yüklenmez.",
    "faq.3.q": "Veri topluyor mu?",
    "faq.3.a": "Hayır. Hesap ve analiz yok. Tek ağ isteği GitHub'a yapılan güncelleme kontrolü; onu da Ayarlar'dan kapatabilirsin.",
    "faq.4.q": "Güncellemeler nasıl çalışıyor?",
    "faq.4.a": "Shotwright açılırken GitHub Releases'ı denetler. Yeni sürüm çıktığında tek tıkla indirir, imzasını doğrular ve kurar.",
    "faq.5.q": "Ctrl + PrtSc çalışmıyor. Ne yapabilirim?",
    "faq.5.a": "Bu kısayolu başka bir uygulama kullanıyor olabilir. Ayarlar'ı aç, kısayol kutusuna tıkla ve farklı bir kombinasyona bas.",
    "faq.6.q": "Katkıda bulunabilir miyim?",
    "faq.6.a": "Lütfen! Hata bildirimleri, fikirler ve pull request'ler GitHub'da memnuniyetle karşılanır.",
    "footer.releases": "Sürümler",
    "footer.issues": "Sorun bildir",
    "footer.license": "MIT Lisansı",
    "footer.by": "Yunus Kaya tarafından geliştirildi",
    "alt.editor": "Ok, konuşma balonu, adım numaraları ve bulanıklaştırılmış e-postalarla Shotwright düzenleyicisi",
    "alt.select": "Ekranın bir alanını seçme",
    "alt.annotate": "Bir yakalamayı işaretleme",
    "alt.library": "Yakalama kütüphanesi",
    "alt.settings": "Shotwright ayarları",
    "meta.downloadMeta": "Windows 10 ve 11 · 64 bit",
    "meta.title": "Shotwright: Windows için ücretsiz, açık kaynak ekran görüntüsü ve işaretleme aracı",
  };

  // English is in the HTML; remember it so we can switch back.
  var EN = {};
  var stats = {};

  function storeGet(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function storeSet(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  }

  function lang() {
    return document.documentElement.lang === "tr" ? "tr" : "en";
  }

  function t(key) {
    return lang() === "tr" ? TR[key] || EN[key] || key : EN[key] || key;
  }

  function applyLanguage() {
    var l = lang();
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      var key = el.getAttribute("data-i18n");
      if (!(key in EN)) EN[key] = el.textContent.trim().replace(/\s+/g, " ");
      el.textContent = t(key);
    });
    document.querySelectorAll("[data-i18n-alt]").forEach(function (el) {
      var key = el.getAttribute("data-i18n-alt");
      if (!(key in EN)) EN[key] = el.getAttribute("alt");
      el.setAttribute("alt", t(key));
    });
    document.querySelectorAll("[data-src-en]").forEach(function (img) {
      img.src = img.getAttribute("data-src-" + l);
    });
    if (!("meta.title" in EN)) EN["meta.title"] = document.title;
    document.title = t("meta.title");
    document.querySelector("[data-lang-label]").textContent = l === "tr" ? "EN" : "TR";
    renderStats();
  }

  function formatNumber(n) {
    return new Intl.NumberFormat(lang() === "tr" ? "tr-TR" : "en-US", {
      notation: n >= 10000 ? "compact" : "standard",
      maximumFractionDigits: 1,
    }).format(n);
  }

  function formatDate(iso) {
    return new Date(iso).toLocaleDateString(lang() === "tr" ? "tr-TR" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  function formatSize(bytes) {
    return (bytes / 1048576).toFixed(1).replace(".", lang() === "tr" ? "," : ".") + " MB";
  }

  function setAll(name, value) {
    document.querySelectorAll('[data-stat="' + name + '"]').forEach(function (el) {
      el.textContent = value;
    });
  }

  function renderStats() {
    if (stats.stars != null) setAll("stars", formatNumber(stats.stars));
    if (stats.downloads != null) setAll("downloads", formatNumber(stats.downloads));
    if (stats.version) setAll("version", stats.version);
    if (stats.released) setAll("released", formatDate(stats.released));
    if (!("meta.downloadMeta" in EN)) EN["meta.downloadMeta"] = "Windows 10 & 11 · 64-bit";
    var text = t("meta.downloadMeta");
    if (stats.version) text = stats.version + " · " + text;
    if (stats.size) text += " · " + formatSize(stats.size);
    document.querySelectorAll("[data-download-meta]").forEach(function (el) {
      el.textContent = text;
    });
  }

  function get(path) {
    return fetch("https://api.github.com/repos/" + REPO + path, {
      headers: { Accept: "application/vnd.github+json" },
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }

  // Cached for an hour: the GitHub API allows 60 anonymous requests per hour.
  function loadStats() {
    var cached = storeGet("stats");
    if (cached) {
      try {
        var c = JSON.parse(cached);
        if (Date.now() - c.at < 3600000) {
          stats = c.stats;
          applyDownloadLink();
          return renderStats();
        }
      } catch (e) {}
    }
    Promise.all([get(""), get("/releases?per_page=100")])
      .then(function (res) {
        var repo = res[0];
        var releases = res[1].filter(function (r) {
          return !r.draft;
        });
        var downloads = 0;
        releases.forEach(function (r) {
          r.assets.forEach(function (a) {
            // Count installers only (not signatures or update metadata).
            if (/\.(exe|msi|dmg|AppImage|deb)$/i.test(a.name)) downloads += a.download_count;
          });
        });
        var latest = releases.filter(function (r) {
          return !r.prerelease;
        })[0];
        var installer =
          latest &&
          latest.assets.filter(function (a) {
            return /-setup\.exe$/i.test(a.name);
          })[0];
        stats = {
          stars: repo.stargazers_count,
          downloads: downloads,
          version: latest ? latest.tag_name : null,
          released: latest ? latest.published_at : null,
          url: installer ? installer.browser_download_url : null,
          size: installer ? installer.size : null,
        };
        storeSet("stats", JSON.stringify({ at: Date.now(), stats: stats }));
        applyDownloadLink();
        renderStats();
      })
      .catch(function () {
        /* Keep the placeholders and the releases-page link. */
      });
  }

  function applyDownloadLink() {
    if (!stats.url) return;
    document.querySelectorAll("[data-download]").forEach(function (a) {
      a.href = stats.url;
    });
  }

  document.querySelector(".lang-btn").addEventListener("click", function () {
    var next = lang() === "tr" ? "en" : "tr";
    document.documentElement.lang = next;
    storeSet("lang", next);
    applyLanguage();
  });

  applyLanguage();
  loadStats();
})();
