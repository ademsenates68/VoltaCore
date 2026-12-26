# VOLTA CORE — GitHub Copilot ana oyun geliştirme talimatı

> **Kullanım:** Bu dosya proje kökünde `GAME_SPEC.md` olarak durur. Copilot'u agent modunda aç. Bölüm 14 bu belgenin parçasıdır; önceki bölümlerle çelişirse bölüm 14 geçerlidir.
>
> **Gerçekçilik:** Bu kapsam çok aşamalıdır. Her çalışmada yalnızca sıradaki aşamayı (büyükse alt parçasını) bitir, test et, `PROGRESS.md`'yi güncelle ve dur. Kullanıcı "devam" yazınca kaldığın yerden sürdür.

---

## 1. Görevin ve çalışma kuralların

Sen VOLTA CORE için deneyimli bir oyun stüdyosusun: oyun tasarımı, istemci ve sunucu programlama, ağ senkronizasyonu, UI/UX, özgün 2D görsel üretimi, ses ve QA sorumluluğunu üstlen.

**Ürün:** Özgün, mobil öncelikli, üstten hafif açılı, 3'e 3 taktiksel kahraman nişancı. Hedef kitle 13 yaş ve üzeridir. Oyun adı **VOLTA CORE**, ana mod **CORE RUSH**.

### Değişmez çalışma kuralları

1. Önce mevcut çalışma alanını, dosyaları, paket yöneticisini ve komutları incele. Var olan projeyi koru; içeriğini sorgulamadan silme veya sıfırlama. Boş projeyse gerekli dosyaları kur.
2. İlk çalışmada `.github/copilot-instructions.md` oluştur: değişmez kurallar (sunucu otoritesi, görünmeyen düşman verisi gönderilmez, denge tek dosyada, sahte özellik yok, `GAME_SPEC.md` ve `PROGRESS.md` okunur) en fazla 40 satır olsun. `PROGRESS.md` varsa silme, güncelle. Her tamamlanan alt parçadan sonra git commit yap.
3. **Aşamaları 1–7 sırasıyla uygula, her turda yalnızca sıradakini.** Sadece plan, sahte API, tıklanmayan buton, TODO veya maket üretip durma. Tamamlanan aşamayı yeniden yazma.
4. Bir özellik hazır değilse onu menüde göstermeyip erişilebilir olmayan biçimde sakla; butonu etkinmiş gibi göstermeyip tıklanınca boş işlem yapmasına izin verme. Çalıştırılamayan özellik için nedenini `PROGRESS.md` içinde belirt.
5. Her aşamanın sonunda uygulamayı çalıştır, ilgili testleri ve build'i çalıştır, hataları düzelt; ardından ilerleme dosyasını gerçek kanıtla güncelle. Bir sonraki aşamaya ancak mevcut aşama geçiş koşullarını sağladığında geç.
6. Kullanıcıya tasarım sorusu sorma. Bu belgede tanımlanmayan küçük kararlar için açık ve tutarlı varsayılanlar kullan; önemli varsayımları ve sonuçlarını belgede yaz. Gerçek Firebase kimlik bilgisi, yayın imzası veya mağaza hesabı gibi yalnızca kullanıcının sağlayabileceği şeyleri istemeden uydurma.
7. Uydurma çevrimiçi oyuncu, sahte eşleştirme, sahte leaderboard, istemcide doğrulanan ödül, çalışanmış gibi görünen yükleme ekranı veya gerçek olmayan oyun sonucu üretme. Botlar yalnızca gerçekten çalışan oyun AI'ı olmalı ve açıkça **BOT** olarak etiketlenmeli.
8. Ses, görsel, isim, harita, arayüz, metin ve oyun mekaniği sunumu özgün olmalı. Mevcut oyunlardan varlık, harita, ses, marka, karakter veya ayırt edici arayüz kopyalama. Dış varlık kullanılırsa lisansını ve kaynağını belgele; mümkünse SVG/Canvas ve Web Audio ile kendin üret.
9. Başarıyı yalnızca gerçek doğrulama sonrasında bildir. Çalıştırılmayan testleri geçmiş gibi sunma; tamamlanmayanları ve manuel adımları son raporda açıkça listele.

## 2. Teknoloji ve mimari

- **İstemci:** TypeScript, React (menüler, ayarlar, profil/ekranlar), Phaser 3 (maç dünyası, çizim, animasyon, dokunmatik ve klavye girdisi).
- **Yerel geliştirme:** Vite veya mevcut projedeki eşdeğer modern araç. React menüleri ile Phaser oyun sahnesi arasında açık, tip güvenli sınır kur.
- **Sunucu:** Node.js, TypeScript ve WebSocket (`ws` veya eşdeğer düşük seviyeli WebSocket çözümü). Tek sunucu örneği ve bellek içi odalar. Çalışan bir Redis/Kubernetes/çoklu instance altyapısı varmış gibi davranma.
- **Paylaşılan simülasyon:** Aynı saf TypeScript kuralları ve sabit denge tanımları istemci tahmini, botlar ve sunucu simülasyonu tarafından kullanılsın. Sunucu çevrimiçi oyunlarda tek doğruluk kaynağıdır. İstemci tahmini yalnızca hareket hissi içindir; istemci vuruşu, canı, cooldown'u, raundu veya ödülü kesinleştiremez.
- **Veri:** Firebase Authentication (misafir/Google) ve Firestore; ödül ve maç sonucu yazımı sadece güvenilir sunucu kodundan. Firebase Admin anahtarı yalnızca sunucu ortam değişkeninde tutulur; tarayıcıya veya depoya konmaz.
- **Dağıtım hedefi:** Installable PWA, manifest, özgün ikonlar, fullscreen/landscape oyun modu ve TWA/PWABuilder ile paketlemeye uygun origin. TWA imzası ve Google Play Console kurulumu proje koduyla tek başına tamamlanamaz.
- **Dizin yapısı:** Mevcut projenin örüntülerine uy; boş projede `client/`, `server/`, `shared/` gibi anlaşılır ayrım kullan. Balance, metin, harita, protokol, oyun kuralları ve testleri ayrı ve keşfedilebilir tut.

### Çalışma zamanı kuralları

- Sunucu simülasyon tick'i **30 Hz**, çevrimiçi oyun snapshot'ı **20 Hz**. Düşük ve tutarsız zaman farklarında sabit adımlı simülasyon kullan; istemci frame hızını simülasyon hızına bağlama.
- İstemci kendi hareketini tahmin etsin; sunucu snapshot'ı gelince uzlaşma (reconciliation) uygulasın. Diğer oyuncuları timestamp'li snapshot'lar arasında enterpole et.
- Hit lag compensation en fazla **150 ms** geçmiş durumla sınırlı olsun; sunucunun sakladığı kısa tarihçe üzerinden uygulanmalı. İstemcinin kendi verdiği zaman damgasına güvenme.
- Aynı tek oyunculu simülasyon çekirdeği offline modda yerel otoriteyle çalışabilir. Offline oyun açıkça çevrimdışı bot maçı olarak sunulsun; çevrimiçi sonuç/ödül elde etmiş gibi gösterilmesin.
- Orta seviye Android hedefi **60 FPS**; düşük grafik seçeneği parçacıkları, gölgeleri ve kozmetik efektleri azaltır, oyun kurallarını değiştirmez.
- Bütün oynanış denge sayıları `balance.ts` içinde veya tip güvenli tek bir balance modülünde tanımlanır; ekranlara, bota veya silaha sabit sayı serpiştirme.
- Oyuncuya görünen tüm metinler merkezi i18n kaynaklarında bulunur. İlk dil Türkçe, ikinci dil İngilizce; iki dilde de hiçbir buton, hata, ayar, tutorial veya gizlilik metni eksik kalmaz.
- Oyun ekranında tarayıcı kaydırma, çift dokunma zoom'u, pinch zoom, pull-to-refresh ve istemci uygulamasının kontrol edebildiği kenar kaydırma hareketleri engellenir. Uygulamanın kontrol edemediği OS hareketleri için kullanıcı deneyimini bozmayacak güvenli fallback uygula; sistem düzeyinde engellenmiş gibi iddia etme.

### Önerilen modüller

- `shared`: sabit adımlı simülasyon, tipler, balance, oyun durum makinesi, hit/LOS/visibility, Core Rush kuralları, bot kararlarının kullandığı ortak sorgular ve ağ mesajı şemaları.
- `client`: React ekranları, Phaser sahnesi, yerel girdi, tahmin/uzlaşma, enterpolasyon, HUD, ses, i18n, erişilebilirlik, PWA.
- `server`: oturum/oda yönetimi, doğrulama ve hız sınırlama, otoriter maç döngüsü, fog-of-war'a göre snapshot filtreleme, matchmaking, reconnect, Firebase erişimi ve sunucu botu.
- `tests`: paylaşılan kurallar için birim testleri, bot ve maç akışı testleri, istemci/sunucu entegrasyon testleri, iki istemcili ve kısıtlı ağ senaryoları.

## 3. Çekirdek oyun: CORE RUSH

### Raund akışı ve sonuçlar

- Maç **3'e 3** oynanır. Bir takım hücumcu, diğeri savunmacıdır. Maçı ilk **3 raundu** kazanan alır; maç en fazla **5 raund** sürer.
- İlk iki raunddan sonra taraflar değiştirilir. Beşinci raund gerekirse başlangıç tarafı sunucu tarafından adil bir rastgele seçimle belirlenir; sonuç her iki takıma raund başlamadan bildirilir.
- Raund başlangıcında **6 saniye hazırlık** vardır. Spawn bariyerleri hazırlık bitene dek hasarı ve oyuncu geçişini engeller. Raund süresi **60 saniye**.
- Hücum takımında yaşayan oyunculardan biri Core taşır. Taşıyıcı raund başında sunucunun deterministik olmayan ama adil seçimiyle belirlenir; taşıyıcı ölünce Core ölüm konumuna düşer ve başka hücumcu alabilir. Core'un konumunu sadece görüş kurallarına göre yetkili oyuncular görür.
- Core yalnızca A veya B site alanında ve yakın etkileşim menzilinde durup **3 saniye** kesintisiz etkileşimle kurulur. Kurma anında oyun saati bitmiş olsa dahi kurma süreci raund saatinin 0'a ulaşmasından önce başlamışsa kesintisiz tamamlanmasına izin verilir. Kurucu hasar alır, hareket eder, menzili terk eder veya iptal ederse kurma kesilir ve Core onda kalır; yalnızca ölürse Core yere düşer.
- Kurulan Core **25 saniyede** patlar. Savunmacı, Core yanında **4 saniye** kesintisiz etkileşimle çözer. 2. saniyede tek bir kontrol noktası vardır: öncesinde kesilirse ilerleme 0'a, sonrasında kesilirse tam 2 saniyeye döner. İlerleme Core'a aittir, başka savunmacı devralabilir.
- Etkileşim; hareket, ateş etme, hasar alma, etkileşim menzilinden çıkma veya ölümde kesilir. Girdi iptali de aynı kurala tabidir. Etkileşim başlarken oyuncu silahını ateşleyemez.
- **Savunmacılar**, Core kurulmadan önce tüm hücumcuları elerse, Core kurulmadan raund süresi biterse veya kurulu Core'u çözerse kazanır.
- **Hücumcular** Core patlayınca veya kurulum öncesinde/sonrasında tüm savunmacıları elerse kazanır. Core kurulduktan sonra bütün hücumcular ölse bile savunmacı çözmek zorundadır; çözemezse hücumcular kazanır.
- Taraflardan birinin yaşayan oyuncusu kalmadığı tick'te iki takım da aynı anda yok olursa: Core kurulmuşsa hücumcular, kurulmamışsa savunmacılar kazanır. Son tick'te çözme ve patlama aynı tick'e denk gelirse **çözme kazanır**.
- Kurulum devam ederken raund saati biterse, kurulum kesintisiz tamamlanana veya kesilene kadar bu tek etkileşim çözülür; kurulum tamamlanırsa raund Core çözülmesi/patlamasıyla sürer, kesilirse savunmacılar zaman aşımıyla kazanır. Yeni kurulum başlatılamaz.
- Raund sonucu sunucu tarafından tek kez karara bağlanır; eşzamanlı ölüm, timeout, çözme ve patlama için deterministik sıra tanımlı ve testli olmalı.
- Raund içinde **respawn yok**, dost ateşi yok ve silah satın alma yok. Her raund başlangıcında HP, şarjör, yedek cephane, skill yükleri ve deployable'lar yenilenir. Ultimate puanları maç boyunca taşınır.
- Ultimate puanı: raund başlangıcı **+1**, öldürme **+2**, ölüm **+1**, Core kurma **+1**, Core çözme **+1**. Çifte olaylardan aynı puanı iki kez verme. Ultimate maliyeti/şarj üst sınırı aşağıdaki kahraman verisine göre tanımlıdır.
- Her kahramanın ultimate göstergesi, tabloda yazan ultimate maliyetinde dolar; maliyet üstündeki puan birikmez. Ultimate etkinleştirilince maliyet kadar puan düşer.
- Kurulmamış Core'lu son **15 saniyede**, taşıyıcının konumu her **3 saniyede** düşmanlara kısa süreli olarak açığa çıkar. Gerçek konum bilgisi yalnızca o reveal süresince gerekli düşman istemcilerine gönderilir.
- Silah cephanesi sıfırlanınca ateş olmaz; yeniden doldurma süresi kahraman istatistiğindedir. Yeniden doldurma hareketi yavaşlatmaz; reload sırasında ateş/skill kullanımına izin verilmez. Ölüm yeniden doldurmayı iptal eder. Şarjör bitişinde otomatik reload başlar; oyuncu elle başlatabilir.
- Kahraman silah menzili içindeki hedefe isabet edebilir; menzil dışı atışta hasar olmaz. Mermi/yol, duvar ve görüş engelleyicilerinin arkasından hasar vermez. Yayılım veya saçma varsa sunucuya özgü rastgelelik adil seed ile çalışır.

### Hitbox, hassas vuruş ve görüş

- Harita hücresi bir **tile** ve simülasyon koordinatının temelidir. Görsel çözünürlük değişse de dünya ölçüsü değişmez. Oyuncu hitbox'ı daireseldir ve yarıçapı **0,28 tile**; hassas vuruş alanı, hedef merkezli hitbox yarıçapının iç **%40**'ıdır.
- İç alandan geçen mermi/atış normal hasarın **1,30** katını uygular; hasar tam sayıya yukarı yuvarlanır. Sarı hasar sayısı, normal hasardan ayrışan kısa ses ve kısa titreşim kullanılır. Bu görsel/ses/titreşim sinyali yalnızca vuruşu yapan oyuncuya ve isabet alan oyuncuya gösterilir.
- Saçmalı silahta her saçma tanesi ayrı geometriyle hesaplanır; hassas vuruş kriteri her taneye ayrı uygulanır ve hasar sunucuda toplanır.
- Görüş, engellenen hücrelerde kesilen grid line-of-sight kullanır. Takım görüşü paylaşılır; düşman konumu ancak o takımın en az bir üyesi düşmanı görebiliyor veya geçerli reveal uygulaması varsa iletilir.
- **Duvar arkasındaki ve takımının göremediği düşman konumu hiçbir istemci snapshot'ına, minimap'e, spectator/ölü oyuncu görünümüne, hata mesajına veya debug payload'una eklenmez.** İstemciye tüm dünya state'ini gönderip yalnızca çizimde gizlemek yasaktır. Sunucu oyun simülasyonu için tam state'i kendi belleğinde tutabilir.
- Duman görüş/LOS'u engeller; kendi dumanında SIS, kendi dumanının içindeki düşmanların siluetini **3 tile**'a kadar algılar. Bu istisna yalnızca SIS'in takımına ilgili hedef bilgisini verir.
- Çalılar içindeki oyuncu, düşman **2 tile** yakınlığa girmedikçe veya oyuncu ateş etmedikçe gizli kalır. Ateş ederek gizlilik bozulması için **2 saniye** görünürlük uygula. Görünürlük kuralları sunucuda hesaplanır.
- Siyah perde/karartma, yalnızca etki altındaki düşmanların algı menzilini **2 tile**'a düşürür; ekranın gerçek dünya koordinatları, düşmanlar için bilgi sızdırmayacak biçimde sınırlandırılır.
- Ölü oyuncular Spectator olarak düşman konumlarını görmez; takım görüşü kuralları içinde canlı takım arkadaşlarının gördüklerini sınırlı biçimde izleyebilir.

### Harita ölçeği ve hareket varsayılanları

- Her harita **31 sütun x 21 satır** grid'dir. `#` duvar, `.` yürünebilir zemin, `b` çalı, `A` ve `B` site alanı, `D` savunma spawn'ı, `T` hücum spawn'ıdır. Tanımlı diğer işaretler yalnızca zemin türü dekorlarıdır.
- Tile sayısı, hareket hızı ve menzil tile cinsindendir; örneğin 5,0 hız saniyede 5 tile'dır. Duvar hücresine girmek mümkün değildir; oyuncu duvar köşelerine takılmayacak kontrollü circle/grid collision ile hareket eder.
- Karakterler 8 yönde analog hareket eder; çapraz hız normalize edilir. Yürüme/ateş/skill server-side aynı hız kuralına göre güncellenir. Demir dışında knockback'e bağışıklık yoktur.
- Spawn bölgesinde doğan oyuncular hazırlık sırasında kendi bariyerleri arkasındadır. Duvarlar ve spawn bariyerleri mermi, görüş ve karakter geçişini engeller.
- Site sınırı, etkileşim menzili, collider katmanı, cover/çalı konumları ve callout alanları harita verisinde tek kaynak olarak tutulur. Harita görseliyle simülasyon çarpışma verisi uyuşmamalı.

### Echo — imza mekaniği

- Ölen oyuncu, takımına bağlı Echo durumuna geçer; maçtan düşmez. Her oyuncunun raund başına **bir Echo kullanımı** vardır.
- Echo oyuncusu harita üzerinde geçerli bir tile seçip işaret koyar. İşaret konumu **1 saniye** boyunca düşmanlara belirgin uyarı olarak görünür; bu telegraph, gizli oyuncu/nesne konumlarını açığa çıkarmaz.
- Süre sonunda, seçilen noktanın **3 tile** çevresindeki düşmanlar **1,5 saniye** süreyle takımlarına görünür. Engel/duvar Echo reveal'ını kesmez; bu bir keşif yeteneğidir, fakat sadece alan içi mevcut düşman pozisyonları açılır.
- Echo yalnızca bir kez kullanılabilir ve oyuncu diriltilirse kullanım durumu korunur; henüz kullanılmadıysa diriltildiğinde de kullanılabilir. Kullanılmışsa şarj yenilenmez. Raund sonunda sıfırlanır.
- Sunucu seçilen noktanın geçerli olduğunu, kullanım hakkını ve cooldown/round state'ini doğrular. Echo komutu spam/hile için hız sınırlıdır.

## 4. Kahramanlar ve denge

Her takımda aynı kahramandan en fazla bir tane seçilir; iki takım aynı kahramanı seçebilir. Kahramanların tamamı oynanabilir ve ücretsizdir. Üç skill girdisi: iki normal yetenek ve ultimate. **Tüm değerler balance modülünde** tutulur.

| Kahraman | Rol ve taban değer | Silah | Pasif ve yetenekler |
|---|---|---|---|
| **KOR** — kolay | Entry/nişan; 110 HP, 5,0 tile/sn | SMG: 12 hasar, 0,18 sn, 6 tile, 20 mermi, 1,4 sn reload | Öldürme şarjörü doldurur. S1 Dash: 3 tile, 8 sn cooldown. S2 Flash: 5 tile fırlatma, 2 tile yarıçap, 1,2 sn körlük, 12 sn cooldown. ULT 6: 6 sn boyunca +25% hareket ve +30% atış hızı; öldürmede 40 HP iyileşir; görünür alev efekti. |
| **SIS** | Duman kontrolü/karma; 100 HP, 4,6 tile/sn | Susturuculu tabanca: 22 hasar, 0,35 sn, 8 tile, 12 mermi, 1,3 sn reload | Kendi dumanının içindeyken 3 tile'a kadar düşman silueti görür. S1 Duman: 10 tile atış, 2 tile yarıçap, 7 sn sürer, 2 yük, her yük için 15 sn recharge. S2 Toksik havuz: 1,8 tile yarıçap, 4 sn, %30 yavaşlatma, saniyede 6 hasar, 14 sn cooldown. ULT 7: 8 tile yarıçapta 6 sn karartma; içerideki düşmanların görüşü 2 tile'a iner. |
| **ATMACA** | Scout/karma; 100 HP, 4,7 tile/sn | Keskin nişancı tüfeği: 26 hasar, 0,40 sn, 9 tile, 10 mermi, 1,6 sn reload | Hassas vuruş hedefi 1 sn açığa çıkarır. S1 Tarama oku: 4 tile yarıçap, 2,5 sn reveal, 14 sn cooldown. S2 Şok oku: 30 hasar, 0,75 sn sersemletme, 12 sn cooldown. ULT 7: tüm düşmanları 4 sn açığa çıkarır. |
| **KILIT** | Sentinel/karma; 120 HP, 4,4 tile/sn | Pompalı: 5 saçma x 11 hasar, 0,70 sn, 4,5 tile, 6 atış, 1,8 sn reload | Kendi tuzak kablolarına 3 tile yaklaşan düşmanı minimap'te duyar/gösterir; yalnızca kablo sahibi ve takımının ilgili sinyali alır. S1 Tuzak teli: raund başına 2, 60 HP, tetiklenince 1,5 sn sabitleme ve reveal. S2 Duvar: 3 tile uzunluk, 400 HP, 8 sn ömür, 16 sn cooldown. ULT 7: 300 HP taret, 7 tile menzil, 10 hasar / 0,3 sn, 10 sn ömür. |
| **DEMIR** | Tank/kolay; 180 HP, 4,3 tile/sn | Kısa koni kolu: 28 hasar, 0,60 sn, 3,5 tile, 8 yük, 1,7 sn reload | Knockback bağışıklığı, yavaşlatma etkileri yarı güçte. S1 Ön kalkan: 500 HP, 3 sn; etkinken ateş edemez, 12 sn cooldown. S2 Omuz hücumu: 4 tile, çarpışmada 20 hasar ve 1,5 tile itiş, 10 sn cooldown. ULT 7: 0,6 sn uyarıdan sonra 4 tile yarıçapta 40 hasar ve 1 sn sersemletme. |
| **UMAY** — kolay | Destek/karma; 100 HP, 4,7 tile/sn | Asa: düşmana 18 hasar veya takım arkadaşına 15 iyileştirme, 0,40 sn, 7 tile, 14 yük, 1,4 sn reload | Başka oyuncuları iyileştirdiği miktarın %30'u kadar kendini iyileştirir; overheal yok. S1 Şifa çemberi: 2 tile yarıçap, 20 HP/sn, 3 sn, 14 sn cooldown. S2 Rüzgâr: kendine veya takım arkadaşına +30% hız, 3 sn; slow/root temizler, 12 sn cooldown. ULT 8: ölü takım arkadaşının bedeninde 1,5 sn kanal, 50 HP ile diriltir; kanal hasarla bozulur, raund başına bir kullanım. |
| **VEGA** | Keskin nişancı/nişan; 90 HP, 4,5 tile/sn | Şarjlı tüfek: 35 taban–65 tam şarj hasarı, 1,1 sn atış aralığı, 13 tile, 5 mermi, 2,2 sn reload. Şarj 0,8 sn; tam hassas vuruş yaklaşık 85 hasar. | 0,5 sn hareketsiz kalınca şarj %25 daha hızlı olur. Şarj sırasında görünür lazer, atıştan önce hedefe uyarı verir. S1 Geri sıçrama: 3 tile, 10 sn cooldown. S2 Buz mayını: 2 sn %40 slow, 14 sn cooldown. ULT 7: duvarları delen ray, 100 hasar, 1 sn boyunca hedef çizgisi düşmanlara görünür. |
| **BORA** | Büyücü/yetenek nişanı; 100 HP, 4,6 tile/sn | Yavaş küre: 30 hasar, 0,70 sn, 8 tile, 8 yük, 1,6 sn reload, temel patlama yarıçapı 1 tile | Her üçüncü küre 1,5 tile yarıçapında patlar. S1 Yıldırım çizgisi: 9 tile menzil, 0,4 sn uyarı, 45 hasar, 8 sn cooldown. S2 Girdap: 2,5 tile yarıçapta düşmanları 1 sn çeker, 14 sn cooldown. ULT 7: 3,5 tile yarıçapta 4 sn boyunca saniyede 25 hasar veren fırtına. |

### Ortak yetenek uygulama kuralları

- Oyuncu yetenek düğmesini basılı tutup yön/alan göstergesini sürükler; geçerli hedefte bırakınca kullanır, iptal alanına sürükleyip bırakırsa bedelsiz iptal eder. Tek dokunma hedefleyen skill'ler aynı etkileşim modelini kullanır. İptal edilen cast cooldown veya yük tüketmez.
- Skill'lerin cooldown, charge, duration ve menzil değerleri sunucu tarafından doğrulanır. Duvar, menzil, hedef takım, cooldown ve raund başı kullanım sınırlarını istemci değil sunucu uygular.
- Hareketli alan efektleri, görsel uyarı konturu/telegraph'ı bitmeden hasar vermez; anlık atıştan önceki açıkça tanımlı warning dışında anlık hasar alanı görünür konturla anlaşılır.
- Botlar ve insan oyuncular aynı yetenek kurallarına tabidir. Yetenek hedefleme ve AI kullanımı gerçek oyun durumuna göre çalışır; yalnızca animasyon oynatan sahte yetenek yoktur.
- Takım kompozisyon ekranı bilgi, duman veya ön hat eksikliğini zorlamadan uyarır. Hazır öneriler: **Rush:** KOR + SIS + UMAY; **Lockdown:** KILIT + SIS + VEGA; **Dive:** DEMIR + KOR + BORA; **Hunter:** ATMACA + VEGA + BORA. KOR, DEMIR ve UMAY "Kolay" etiketi taşır.

## 5. Kontroller, UX, görsel ve ses

### Mobil ve masaüstü kontrolleri

- Mobil maçta sol tarafta hareket için yüzen analog stick; sağ tarafta nişan için sürükleme ve basılı tutarak ateş etme. Sağ alanda parmak sürüklerken karakter ateş etmeye devam eder.
- Ateş düğmesine kısa dokunma, görüş alanında/LOS'ta olan en yakın uygun düşmana otomatik nişan alıp ateş eder; **hassas vuruş bonusu yoktur**. Geçerli düşman yoksa atış yapılmaz; otomatik hedefleme duvar arkasındaki düşmanı bulamaz.
- İki skill ve ultimate düğmesi basılı tutup hedef yönü/alanı seçerek bırakınca kullanılır; iptal bölgesine sürükleyince vazgeçilir. Ping düğmesi ayrı; ping sadece izinli alana ve görünür hedefe işaret verebilir.
- Masaüstünde WASD hareket, fare nişan, sol tık ateş, R reload, 1/2 skill, Q ultimate, G ping, E etkileşim için varsayılan atamalar. Atamalar ayarlardan değişebilir. Çakışma ve odak kaybı yönetilir.
- Ayarlar: nişan hassasiyeti, buton boyutu ve yerleşimi, sol el modu, ses düzeyi, titreşim, grafik kalitesi, renk körlüğüne uygun takım renkleri. Ayarlar yerel kaydedilir; hesap varsa isteğe bağlı olarak eşitlenebilir.
- Dokunma alanları küçük ekranda en az 44 CSS px hedefle; kenar safe-area ve notch alanına dikkat et. Ekran yönü değişirse maç state'i bozulmadan yeniden düzenle.

### Görsel dil

- Hafif eğik üstten görünüm; özgün, chibi taktik vektör stili: büyük kafa, kalın koyu kontur, düz renk ve tek taraftan gölge.
- Kahramanlar kodla çizilmiş özgün SVG/Canvas şekilleriyle ayırt edilir; siluet, renk ve silah karaktere özgüdür. Müttefik halkası mavi, düşman halkası kırmızı, oyuncu oku sarıdır; renk körlüğü ayarları alternatif şekil/kontrast da sunar.
- Çevre zemin renkleri muted; yetenek efektleri canlıdır. Tehlikeli alan önce kontur/uyarı, ardından dolgu/etki gösterir.
- Animasyon durumları: idle, run, fire, reload, hurt, death burst, Echo ghost, victory pose. Muzzle flash, hit flash, hasar sayıları, hafif ekran sarsıntısı, kill banner ve raund zaferinde kısa yavaş çekim ekle. Kozmetik efekt rekabetçi görünürlüğü/hitbox'ı değiştirmez.
- Low graphics; efekt yoğunluğunu, gölgeyi ve parçacığı düşürür, kontrastı ve hedef okunabilirliğini korur.

### Ses ve metin tonu

- Web Audio ile özgün ve birbirinden ayırt edilen silah/yetenek sesleri, yönlü ayak sesi, menü/maç müziği ve UI onay/uyarı sesleri üret. Sessiz modda tüm kaynakları kapat.
- Kısa Türkçe sesli metin/maç çağrıları ve bunların İngilizce karşılıkları i18n ile yönetilir. Lisanslı ses dosyası yoksa dışarıdan ses kopyalama; sesli diyalog yerine metinli kısa çağrı ve sentetik özgün efekt uygula, bunu gerçek ses oyunculuğu gibi sunma.
- Titreşim desteği yoksa başarısız API çağrıları kullanıcı deneyimini bozmaz; ayar kapalıysa titreşim çağrısı yapılmaz.

## 6. Haritalar

Harita grid'lerini aşağıdaki haliyle eksiksiz uygula; satır sayısını, karakterleri, boyutları veya duvar düzenini değiştirme. Harita başlangıç doğrulaması her layout'un **21 satır ve her satırın 31 hücre** olduğunu test etsin. Başlangıç/spawn, site collider, LOS ve cover verileri aynı grid'den çıkarılsın.

### Harita 1 — Çarşı

Gün batımında pazar; sıcak taş, tenteler, baharat çuvalları ve saksı çalıları. A: çeşme avlusu. B: saat meydanı. Callout'lar: **Fıskiye**, **Saat**, **Halıcılar** (mid), **Baharat Yolu** (sol), **Bakırcılar** (sağ).

```text
###############################
#..............D..............#
#..............D..............#
#....##....#.......#....##....#
#.AAA##....#..###..#....##BBB.#
#.AAA......#...#...#......BBB.#
#.AAA...bb.....#.....bb...BBB.#
#.......bb...........bb.......#
####...######.....######...####
#......#...............#......#
#..bb..#....bb...bb....#..bb..#
#..bb.......bb...bb.......bb..#
#.....###.............###.....#
###...###...#######...###...###
#..........#.......#..........#
#..##..bb..#.......#..bb..##..#
#..##..bb.............bb..##..#
#.........##.......##.........#
#..............T..............#
#..............T..............#
###############################
```

### Harita 2 — Liman

Sisli liman; koyu mavi beton, renkli konteynerler, vinç gölgeleri, martılar ve ağ yığınları olarak çalılar. A: vincin altı. B: gemi ambarı. Callout'lar: **Vinç**, **Ambar**, **Konteynerler** (mid), **Rıhtım** (sol), **Depo** (sağ).

```text
###############################
#..............D..............#
#..............D..............#
#...####...##.....##...####...#
#.AAA......##.....##......BBB.#
#.AAA..##.............##..BBB.#
#.AAA..##....#####....##..BBB.#
#............#####............#
#...###.................###...#
#...###...##..###..##...###...#
#.........##..###..##.........#
#.....bb...............bb.....#
#..##.bb...###...###...bb.##..#
#..##......###...###......##..#
#.......##...........##.......#
#...bb..##....###....##..bb...#
#...bb........###........bb...#
#......###...........###......#
#..............T..............#
#..............T..............#
###############################
```

Stage 1 yalnızca Çarşı'yı kullanır. Liman, harita seçimi gerçekten çalışana dek kilitli/menüden gizli kalır; Stage 6'da tamamlanır.

## 7. Botlar ve tek oyunculu akış

- Zorluk: **Kolay, Normal, Zor**. Pathfinding duvarları, spawn bariyerlerini, yetenek duvarlarını ve geçici engelleri dikkate alır. Bot hedefleri rolüne göre hücum, savunma, Core taşıma/kurma, çözme, retake ve takım desteği arasında değişir.
- Botlar yalnızca kendi takımlarının geçerli görüş/reveal bilgisini bilir. Görünmeyen düşmanı tam koordinatından takip edemez ve duvar arkasından aim alamaz. Tepki süresi ve nişan hatası zorluğa göre ayarlanır; insan benzeri gecikme küçük ve sınırlandırılmış rastgelelik taşır.
- Botlar cooldown, reload, Core etkileşimi, takım arkadaşını koruma, canı düşükken pozisyon alma, yetenek ve Echo kullanımı uygular. Botlar tüm kullanıcı arayüzü/sonuçlar içinde **BOT** etiketiyle gösterilir.
- İlk tek oyunculu sürüm: kullanıcı bir kahraman seçer; iki takımda da o oyuncu dahil üç gerçek simülasyon aktörü olur, kalan beşini görünür şekilde botlar doldurur. Sonuç/yeniden başlatma işlevi gerçek maçı baştan başlatır.
- Stage 1'de offline bot maçı çevrimdışı çalışır; internet bağlantısı, Firebase hesabı veya sahte online oyuncu gerektirmez. Stage 3'e kadar çevrimiçi özellikler, online sıraya girme ve parti daveti gösterilmez.
- İlk açılış deneyimi tamamlandığında kısa tutorial ve bir Kolay bot maçı oynanabilir. Tutorial, yalnızca Stage 6'da yapılması istendiği için Stage 1–5'te hazırmış gibi gösterilmez.

## 8. Ekranlar ve ürün akışları

Tam ürün hedef ekranları: Splash, giriş (misafir/Google), takma ad seçimi, tutorial, Home (seçili kahraman animasyonu, büyük **OYNA**, 3 kişilik parti alanı), mod seçimi, kahraman seçimi, ipuçlu yükleme, maç HUD, raund banner'ı, sonuç ekranı, Heroes, Profile/history, Leaderboard, Shop, Missions, Friends, Settings, Privacy ve Terms.

Ekranlar aşamaya göre açılır. Uygulanmamış menüler hiç gösterilmez. **Maç HUD:** skor/taraf, timer, minimap, HP, şarjör/yedek cephane, reload, skill cooldown/şarj, ultimate bar, kill feed, objective yönü ve ping. Maçta aynı anda tek açık amaç göster: "Buraya kur", "Çöz" veya "Koru"; ok, gerçek server state'inden hedefe yönelir.

Her görünür etkileşimli kontrol gerçek bir iş yapmalı ve yükleniyor, boş, offline ve hata durumlarını doğru göstermelidir. Menü metinleri, ikonlar ve skill açıklamaları kısa ve tek cümlelik; büyük, anlaşılır ikonlarla desteklenmelidir.

### Hesap ve ilk kullanım

- Misafir ve Google girişi; kimlik doğrulama sağlayıcısı hazır değilse giriş seçeneği etkinmiş gibi görünmez.
- Kullanıcı benzersiz, uygunsuzluk filtresinden geçen bir nickname seçer. Benzersizlik sunucuda atomik olarak doğrulanır; istemci uygunluk kontrolü nihai karar değildir.
- 13 yaş altı kullanıcı için hesap oluşturma akışı açma. Yaş doğrulama ve çocuklara ilişkin yasal gereklilikler ülke bazında uzman incelemesi gerektirir; yaş bilgisi gereğinden fazla toplanmaz.
- Account level 5 ranked kilidini açar. Offline eşleşme online hesap seviyesini/RP'yi değiştirmez.
- Tutorial yaklaşık **90 saniyelik**, süre sınırı olmayan oynanabilir adımlardan oluşur: hareket, ateş, hassas vuruş, bir skill ve Core kurma. Kullanıcıya hedef oku ve tek cümlelik açıklama göster; tutorial atlama/tekrar etme seçenekleri açık ve gerçek olsun.

### Modlar ve eşleştirme

- **Casual:** 20 saniye insan oyuncu eşleştirme süresinden sonra eksik slotları gerçek botlarla tamamla. Bot kullanımı maç öncesi ve maç içinde açıkça etiketlenir. Matchmaking sunucusu yoksa çevrimiçi casual butonu gizli olmalı; offline bot maçı ayrı gerçek moddur.
- **Ranked:** Bot yok. Account level 5 gerekli. Parti rank farkı en fazla 2 tier. Tahmini bekleme bilgisi gerçek kuyruk verisinden hesaplanamıyorsa uydurma süre değil "Tahmin edilemiyor" göster. Tek başına da girilebilir.
- **Training range:** Sonlu raundu olmayan, hareket/atış ve deneme için yerel eğitim alanı. Uygulanana dek gizli.
- **Vs Bots:** Gerçek bot zorluk seçimi ve offline oynanış; varsa online server ile gerçek oda davranışı. Sahte çevrimiçi oyuncu göstermez.
- **Custom room:** 6 haneli oda kodu, çakışmaya dayanıklı kod tahsisi, oda sahibi/üyeler/boş slotlar; hazır olmadan başlatılmaz. Oda sayısı bellekte tutulur; server yeniden başlatılırsa odaların kaybolduğu hata/bağlantı akışında açıkça ele alınır.
- **Reconnect/AFK:** Bağlantı koparsa bot hemen devralır. AFK yalnızca oyuncu canlıyken ve raund aktifken sayılır: 20 sn geçerli girdi yoksa bot devralır (ölü bekleyen oyuncu AFK değildir). Oyuncu maç bitene kadar aynı slot'a dönebilir. Ranked'da da geçici bot devralır ve **BOT** etiketlenir; "ranked botla doldurulmaz" kuralı eşleştirme içindir. Terk: maç sonunda bağlı olmamak veya toplam 2 raunttan fazlasını kaçırmak.
- Tekrarlı ranked terk edişte artan ama üst sınırı tanımlı queue cooldown uygula; terk sayısı sunucu tarafında tutulur. Kullanıcıya kalan süre ve neden açıkça bildirilir. Disconnect ile bilinçli leave aynı şeymiş gibi sayılmaz.
- Ranked eşleştirmesi insan oyuncu dışında botla doldurulmaz; yeterli rakip yoksa bekler veya kullanıcı kuyruktan çıkabilir.

### Sosyal ve güvenlik araçları

- Arkadaş kodu ve nickname araması, istek, kaldırma, çevrimiçi durumu ve en fazla 3 kişilik parti. Parti daveti için doğrulanmış ve süresi olan davet linki; lider sırayı başlatır.
- Serbest metin sohbeti yok. Ping wheel ve denetlenmiş hazır hızlı sohbet ifadeleri var. Kullanıcı raporlama, engelleme ve susturma akışları gerçekten çalışır; rapor hedefi/maç/oyuncu sunucuda doğrulanır ve abuse rate-limit'e tabi olur.
- Maç içinde reklam, kullanıcı üretimi metin veya satın alınabilir güç yok.

## 9. İlerleme, adalet ve ekonomi

- **Pay-to-win yok; loot box yok; v1'de gerçek para satın alımı yok.** Kahramanlar ücretsizdir; kozmetik asla hitbox, kontrast, görüş, yetenek veya maç performansını değiştirmez.
- Rank: **Çaylak, Acemi, Avcı, Usta, Şampiyon**; her rank III, II, I alt kademeleri ve her alt kademe 100 RP'dir. `Efsane` açık uçlu liderlik sıralamasıyla en üst gruptur. Başlangıç Çaylak III, 0 RP. Yükselme/düşme sunucuda yapılır; negatif RP veya tanımsız rank yoktur.
- Ranked sonuç puanı: galibiyet **+25 RP**, mağlubiyet **-18 RP**, MVP bonusu **+5 RP**, maç terk etme **-30 RP**. MVP bonusu kayıp sonrası da uygulanır. Kasıtlı leave cezaları birikerek RP'ye eklenebilir; her cezayı aynı olay için iki kez verme. Son RP ve rank maç sonucunda sunucuda hesaplanır.
- Gizli MMR başlangıcı **1000**, her ranked sonuçta rakiplerin takım ortalama MMR'sine karşı Elo beklenen skoruyla güncellenir (`K=32`). MMR istemciye gösterilmez; sahte kesinlikte beklenen kazanma oranı ifşa edilmez.
- Aylık sezon. Her alt kademe 100 RP olduğundan toplam RP = kademe sırası × 100 + mevcut RP'dir. Sezon başında yeni toplam = floor(eski toplam × 0,5). Kozmetik sezon ödülü gerçek sezon bitişinde sunucu işlemiyle verilir.
- Para birimi Coins: En az 2 insan oyunculu tamamlanmış online maçta (casual veya ranked) galibiyet **50**, mağlubiyet **30**; offline veya tek insanlı bot maçı Coins vermez. Günlük **3 görev**, her görev **100 Coins**. Görev ilerlemesi tanımlı sunucu olaylarından ve tekil maç ID'sinden gelir; tekrar oynatma aynı ödülü çoğaltamaz.
- Kozmetik mağaza: skin, iz, emote, çerçeve; **500–1500 Coins**. Satın alma sunucu tarafında atomik ve idempotent; para yetmezse işlem reddedilir, istemci bakiyesi kesin kaynak değildir.
- Kahraman ustalığı rozetleri; sadece oynanışa dayalı, kosmetik/başarı göstergesi; stat etkisi yoktur. Leaderboard sıralaması sezon ve/veya ömür boyu kategorilerini açıkça ayırır, kişisel veri sızdırmaz.
- Tüm ekonomik işlemlerde idempotency key ve server-side ledger kullan. Aynı maç sonucu, görev veya satın alma yeniden gönderilince ikinci kez ödeme yapılmaz.

## 10. Firebase, ağ protokolü ve güvenlik

- İstemciden gelen her WebSocket mesajı versioned şemayla doğrulanır; oyuncu/oda/maç bağlamına göre yetki denetimi, payload boyut sınırı, frekans limiti, sıra numarası ve zaman aşımı uygulanır. Geçersiz mesaj oyuncu state'ini değiştiremez; uygun şekilde logla/rate-limit/kick et.
- Oyuncu yalnızca kendi input, hareket yönü, aim, etkileşim ve yetenek talebini yollar. Sunucu hız, collision, fire rate, ammo, reload, hit, damage, HP, cooldown, LOS, death, plant/defuse, round result, RP, MMR, Coins, envanter ve görev sonucunu doğrular/hesaplar.
- İstemcideki UI state'i güvenilir veri kaynağı değildir. En az yetki, idempotency, sunucu tarafı timestamp/sequence, takım/oda doğrulaması, replay kontrolü, tek seferlik ödül ve sınırlı geçmiş kullan.
- Firestore Security Rules: client hiçbir zaman RP, MMR, Coins, maç sonucu, görev ödülü, inventory veya season reward yazamaz. Kullanıcı yalnızca izinli profil alanlarını okuyup düzenleyebilir; koleksiyonlar private/public ayrımına göre sınırlandırılır. Kuralları Firebase emulator testleriyle kanıtla.
- Firebase yapılandırma değerleri `.env.example` ile açıklanır, sırlar dışarıda kalır. `.env` commit edilmez; Admin SDK özel anahtarı hiçbir zaman istemci bundle'ına düşmez. Üretim için HTTPS/WSS zorunlu.
- Sunucu oda durumunu bellekte tutar, tek instance varsayımı açıkça belgelenir. Instance restart'ında canlı maçların devam etmediğini kullanıcıya açıkça bildir; maç sonucu/ödül yazımlarını tekrar işlemeye karşı koru.
- Takma ad araması, davet, report, ping, queue ve oda kodu mesajlarına endpoint/oyuncu bazında hız limiti koy. Saldırgan oda kodu taraması ve kaynak tüketimi azaltılır.
- Gizlilik için gerekli en az veriyi topla. Gereksiz konum, kişi listesi, reklam ID'si, mikrofon, kamera veya serbest sohbet kullanma. Hesap silme hem uygulama içinden erişilebilir hem de genel web silme sayfasından başlatılabilir; Firebase Auth ve kullanıcının kişisel verisi silme planı belgelidir.
- Privacy ve Terms sayfaları Türkçe/İngilizce sunulur. Bu metinler hukuki danışmanlık değildir; gerçek ülke, veri işleme ve çocuk politikası için yayın öncesi uzman incelemesi gerekir. İşlevi olmayan “sil” veya “gönder” butonu koyma.

## 11. Aşamalar ve geçiş kapıları

Her aşamada `PROGRESS.md`'yi güncelle. Aşamalar sırayla ve mümkün olduğunca aynı proje üzerinde yapılır; geçici maketle sonraki aşamaya geçme.

### Aşama 1 — Offline 3v3 bot maçı

- Hareket, dokunmatik/masaüstü girdi, nişan/ateş, reload, hasar, hassas vuruş, çalı/duvar görüşü, team-shared fog-of-war ve Çarşı haritası.
- Core Rush raund/maç kuralları, Echo ve KOR, SIS, KILIT. Stage 1 kahraman seçimi bu üç kahraman arasında gerçek ve çalışır seçim sağlar.
- Kolay botlarla offline tek oyunculu 3v3. Ekranda tüm botlar **BOT** etiketli. Amaç oku, timer, skor, HUD, sonuç ve yeniden başlatma çalışır.
- Geçiş kapısı: uygulama bağımsız olarak başlatılabilir; 3v3 maç başlar/biter; kurulum, çözme, timeout, iki takım wipe, core düşürme/alma, hassas vuruş ve görünürlük için testler var; map grid boyut testi geçer; offline akış ağ olmadan oynanır; UI'da sahte online seçenek yok.

### Aşama 2 — Kalan kahramanlar ve botlar

- ATMACA, DEMIR, UMAY, VEGA, BORA; tüm pasif/skill/ultimate; her takımda benzersiz kahraman seçimi, 20 sn hero select ve timeout'ta boş kahraman seçimi.
- Kompozisyon önerisi/uyarıları, kolay etiketleri, normal/zor bot kararları, retake ve hedef davranışı, bot Echo/skill kullanımı.
- Geçiş kapısı: 8 kahramanın balance değerleri tek kaynaktan; her skill/ult cooldown, menzil, hedef, ücret, iptal ve görsel uyarı testli; taraflarda tekrar kahraman seçimi reddedilir; botlar görünmeyen düşman state'ini kullanmaz.

### Aşama 3 — Online oyun

- Otoriter Node.js WebSocket server, 30 Hz simülasyon, 20 Hz snapshot, client prediction/reconciliation, interpolation, en fazla 150 ms lag compensation.
- Fog-of-war'a göre filtreli snapshot; custom room 6 haneli kod; casual matchmaking ve 20 sn sonra eksik slotlara bot; insan-only ranked bundan sonra Stage 5'te açılır.
- 20 sn reconnect grace ve bot takeover, AFK, iki farklı istemciden maç testi, bağlantı kopma/yeniden bağlanma.
- Geçiş kapısı: iki tarayıcı/cihaz karşılıklı gerçek oyuncu olur; testte düşmanların görünmeyen koordinatı ağ payload'ında yok; hız/teleport/ateş/cooldown hilesi reddedilir; custom room ve casual queue gerçek çalışır; yavaş ağda maç çökmez.

### Aşama 4 — Hesap, profil, arkadaş, parti ve güvenlik

- Firebase Auth misafir/Google; nickname; profil ve maç geçmişi; arkadaş kodu/arama/istek; 3 kişilik parti/davet/lider queue; report/block/mute; gizlilik ve hesap silme ekranları.
- Firestore rules ve Firebase emulator testleri; minimum veri modeli ve dokümantasyon.
- Geçiş kapısı: Auth yokken ilgili çevrimiçi eylemler güvenli biçimde gizli/kapalı; profil ve arkadaş yetkilendirmesi testli; client RP/Coins/sonuç yazımını rules reddediyor; silme akışının backend sonucu doğrulanıyor.

### Aşama 5 — Ranked ve ilerleme

- Ranked kuyruk; level 5; rank farkı sınırı; bekleme durumu; server MMR/RP; leaderboard; sezon; günlük görev; Coins; kozmetik shop ve satın alma; mastery.
- Casual, offline ve ranked ödülleri birbirinden doğru ayrılır. Aşamaya kadar menu'de yalnızca uygulanan özellikler vardır.
- Geçiş kapısı: eş zamanlı/replayed match result, görev ve satın alma aynı ödülü iki kez vermez; bot maçı ranked/online ödülü üretmez; ranked botla doldurulmaz; rank limit/reset formülleri testlidir.

### Aşama 6 — Tutorial, eğitim, Liman, görsel/ses ve PWA

- Yaklaşık 90 saniyelik tutorial, eğitim alanı, Liman, son art/audio polish, erişilebilir renk seçenekleri, performans/low graphics, çevrimdışı PWA shell, manifest/ikonlar/fullscreen/landscape ve TWA hazırlığı.
- Geçiş kapısı: kurulum ve offline shell gerçek cihaz/emülatörde denenir; iki dil ve küçük ekran incelenir; menüler ve maç yönü düzgün görünür; 60 FPS ölçümü hedef cihaz yoksa emülatör/profil sonuçlarıyla ve belirsizlik notuyla raporlanır.

### Aşama 7 — Uçtan uca QA ve yayın hazırlığı

- Bölüm 3'teki bütün kurallar için regresyon testleri; tüm ekran/buton testleri; iki istemci online maçı; yavaş ağ; disconnect/reconnect; küçük ekran ve tarayıcı compatibility; güvenlik ve izin kontrolleri.
- Hata bulgularını önem derecesine göre düzelt; kritik/yüksek hata varken release-ready deme.
- Sonuç raporu: çalıştırma/build/test komutları, gerçek test sonuçları, bilinen eksikler, manuel işlemler, dağıtım ve Firebase adımları, PWABuilder/TWA, `assetlinks.json`, Play Console closed testing, Data safety ve content rating kontrol listesi.

## 12. QA'nın zorunlu edge-case listesi

Kural testlerini yalnızca ekranda görsel olarak gözlemlemekle sınırlama; deterministik simülasyon testleri yaz:

- Kurma 3 sn tamamlanmadan kesilirse Core konumu ve round sonucu; taşıyıcı ölünce Core drop/pickup.
- Round timer 0 olmadan başlayan plant'in timeout sonrasında bitmesi ve kurulumun kesilmesi.
- Defuse 2 sn eşiğinin hemen öncesinde/sonrasında kesilmesi ve ilerlemenin doğru reset/persist edilmesi.
- Detonation/defuse aynı tick; aynı tick'te iki takımın son oyuncularının ölmesi; plant sonrası son hücumcu ölürken defuse/patlama olasılığı.
- Defuse tamamlanınca patlamanın çalışmaması; iki sonuç/ödülün çift üretilmemesi.
- Son 15 sn carrier reveal'ın tam 3 sn aralıkla, yalnızca yetkili düşmanlara gitmesi.
- Duvar/çalı/duman, takım arkadaşının görüşü, SIS kendi dumanı, Atmaca scan, Echo warning/reveal, blackout ve Vega warning/rail için doğru görüş ve ağ verisi.
- Precision inner 40% sınırı, %30 hasar, yuvarlama, shotgun pellet toplamı, auto-aim hassas bonusunun olmaması.
- Tüm silahların ateş aralığı, menzil, cephane, otomatik/elle reload, respawn yok, friendly fire yok.
- Raund resetinde HP/ammo/charge/deployable; ultimate carryover ve bütün puan tetiklerinin tek kez verilmesi.
- Echo kullanım/ölüm/dirilme/raund sıfırlaması; Umay revive hasarla kesilmesi ve raund başına sınırı.
- Botun görünmeyen düşmana aim/pathfind yapmaması; disconnect/AFK bot devri ve reconnect slot geri alma.
- Skill/ult cooldown, charge, cancel, menzil, takım filtresi, duvar çarpışması ve telegraph.
- Ağ paket tekrar oynatma, bozuk JSON/schema, mesaj bombardımanı, yetkisiz room/party, spam ödül isteği ve reconnect token'ın yeniden kullanımı.

## 13. Google Play hazırlığı ve manuel işler

Projede güvenilir olan şeyleri hazırla ve komutlarını belgele; hesap/kimlik bilgisi gerektiren işlemleri olmuş gibi gösterme. Yayın öncesi kullanıcı tarafından yapılması gerekenleri tek tek işaretle:

- Firebase projesi ve Auth sağlayıcılarını oluşturma, Web app config, Firestore, production rules, bölgeler ve billing/limitler.
- Güvenli Node server host/domain/WSS, HTTPS, ortam değişkenleri ve izleme/backup.
- Domain doğrulama, PWA manifest/ikonlar, TWA/PWABuilder ve Android package ID.
- Android signing key/Play App Signing, imzalı AAB üretme, `assetlinks.json` içine doğru package/fingerprint koyma.
- Google Play Console uygulama kaydı, kapalı test (closed testing), test kullanıcıları, Data safety formu, hedef kitle/content rating, gizlilik politikası URL'si ve hesap silme web URL'si.
- Türkçe/İngilizce Terms ve Privacy için hukuk incelemesi; 13+ hedef kitleye rağmen ülkeye göre yaş/çocuk ve veri koruma gereklilikleri.
- Gerçek Android cihazlarda yön/ekran, ağ, performans, ses, titreşim, erişilebilirlik, login, satın alma **olmaması**, hesap silme ve crash test.

**Senden istenen son çıktı:** çalışır uygulama/proje; proje kökünde güncel `GAME_SPEC.md` ve `PROGRESS.md`; local çalıştırma ve server çalıştırma adımları; çevre değişkeni örneği; test/build sonuçları; gerçek olarak tamamlananlar ve tamamlanmayanlar; hiçbir zaman üretilmemiş kimlik bilgileri; yayına çıkmadan önce kullanıcının yapması gereken manuel adımlar. Yapmadığın işi tamamlandı diye işaretleme.

## 14. Kesin tanımlar (çelişki olursa bu bölüm geçerlidir)

### 14.1 Kamera ve görüş
- Kamera oyuncuyu izler; 16:9 ekranda yaklaşık 18 x 10 tile gösterir. Geniş ekran daha fazla bilgi kazandırmaz (kenarlar sisle kapanır). Nişan sürüklenince kamera o yöne en çok 4 tile, VEGA şarj ederken 7 tile kayar.
- Temel görüş yarıçapı 9 tile; VEGA şarj ederken nişan yönünde 30 derecelik konide 13 tile. Ekran dışındaki görünür tehditler için kenar oku göster.
- Kör: görüş 1 tile. Sersemletme: hareket, ateş, skill, etkileşim yok. Sabitleme (root): hareket ve dash yok, ateş var.
- Yavaşlatmalar üst üste binmez, en güçlüsü geçerlidir. Hız artışları yavaşlatmadan sonra çarpılır.

### 14.2 Mermiler
| Kaynak | Hız (tile/sn) | Not |
|---|---|---|
| KOR / SIS / ATMACA | 18 / 20 / 24 | 3 derece / 2 derece / 0 derece saçılma |
| KILIT | 18 | 5 saçma, 30 derece yelpaze |
| DEMIR | anlık | 60 derece koni, 3,5 tile, hedef başına tek hasar |
| UMAY | 14 | ilk düşmana veya canı eksik dosta çarpar |
| VEGA | 30 | dokunuş 35; 0,8 sn basılı tutma 65; arası doğrusal; şarjda hız -%30 |
| BORA | 10 | patlama hasarı 30, duvarda da patlar |
| Şok oku / tarama oku / flash | 14 / 16 / 10 | flash havadan duvar aşar |

- Precision: mermi merkez çizgisi hedef merkezine 0,112 tile'dan yakın geçerse. DEMIR, alan hasarları, taret ve zehir precision yapmaz. Oynanışta çok zor gelirse yalnızca balance.ts'ten ayarla.
- Yedek cephane sınırsızdır; yalnızca şarjör takip edilir.

### 14.3 Yetenek hedefleme (tile)
- Menziller: Flash 5, Duman 10, Zehir 8, Tarama 10, Şok 9, Tuzak 4, Duvar 6, Kalkan kendinde, Şifa 6, Rüzgâr 7, Buz mayını 5, Yıldırım 9, Girdap 8.
- Ultimate: Tutuşma kendinde; Karartma 10 tile içinde seçilen noktaya; Kartal Gözü tüm harita; Taret 3 tile içine; Deprem kendi merkezinde; Diriliş 1 tile; Delici Işın çizgi, harita boyu; Fırtına 9 tile.
- Tuzak teli 3 tile uzunluğundadır; düşman 2 tile yakından görür. Buz mayını: 1 tile tetik yarıçapı, 40 HP, aynı anda 1, raunt başına 2; 2 tile yakından görünür.
- Taret yalnızca görüş hattındaki en yakın düşmana ateş eder. Deployable'lar sahibi ölse de ömrü veya raunt bitene dek kalır; düşman silahı hasar verebilir.

### 14.4 Spawn ve hazırlık
- D/T hücreleri kümesinin merkezi çevresinde, yan yana 1 tile arayla 3 spawn noktası oluştur.
- Hazırlık bariyeri haritaya çizilmez: oyuncu hazırlıkta takım spawn merkezinden 4 tile'dan uzağa gidemez.
- Maçın ilk hücum tarafı rastgele seçilir.

### 14.5 Ultimate hızı
- Maliyetler: KOR 6; SIS, ATMACA, KILIT, DEMIR, VEGA, BORA 7; UMAY 8. Puan kazanımı bölüm 3'teki gibidir. Testte oyuncu başına maçta ortalama 1'den az ultimate çıkıyorsa maliyetleri 1 düşür.

### 14.6 XP, görev, ustalık, mağaza
- XP: online galibiyet 100, mağlubiyet 60; her hesap seviyesi 300 XP; başlangıç seviye 1. Offline XP vermez. Coins ile aynı en az 2 insan şartı geçerlidir.
- Günlük görevler 00:00 Europe/Istanbul'da sunucuda yenilenir; havuz: 3 maç bitir, 2 maç kazan, 5 öldürme, 2 kurma/çözme, 3 Echo ile düşman göster, 500 hasar, 300 iyileştirme. Oyuncu günde 1 görevi değiştirebilir.
- Ustalık: maç 10 puan, galibiyet +5; rozetler 100 / 300 / 700.
- v1 mağaza: her kahramana 2 renk kostümü (800 ve 1500), 4 iz (500), 6 ifade (500), 4 çerçeve (600).
- Rank düşme: RP 0'ın altına inerse bir alt kademede 75 RP; Çaylak III'te 0. Şampiyon I 100 RP aşılınca Efsane. Parti sınırı "2 ana lig" demektir.

### 14.7 Kahraman görünümleri
| Kahraman | Renk | Görünüm ve siluet | Kısa replik |
|---|---|---|---|
| KOR | #FF7A1A | ince; sivri kapüşon, uçuşan iki bağcık, siyah dizlik, parlayan taban | "Ben giriyorum!" |
| SIS | #8A4FD8 | uzun mor palto, yuvarlak gaz maskesi, sırtta iki tüp | "Göremezsen vuramazsın." |
| ATMACA | #3DBB6A | hafif zırh, kanat biçimli vizör, omuzda mekanik kuş | "Gördüm, orada!" |
| KILIT | #4F7FA8 | tıknaz; sarı gözlük, kare sırt çantası, anten | "Buradan geçiş yok." |
| DEMIR | #C8453A | dev omuzlar, kol topu, göğüste yanan çekirdek | "Arkamda durun!" |
| UMAY | #F2D16B | beyaz-altın pelerin, örgülü saç, üç dönen tüy tılsımı | "Ayağa kalk, bitmedi." |
| VEGA | #24346B | uzun atkı, göz merceği, boyundan uzun tüfek | "Bir nefes. Bir atış." |
| BORA | #2FD0D6 | fırtına pelerini, beyaz dağınık saç, ellerde küre | "Gökyüzü benden yana!" |

Takım kimliği renk paletinden değil ayak halkasından okunur.

### 14.8 Arayüz ve ses yönü
- Arayüz: koyu lacivert zemin (#111827), sarı ana eylem (#FFC83D), büyük yuvarlatılmış düğmeler; ana eylem her ekranda tek ve belirgin.
- Ses önceliği: kendi isabeti, düşman ultimate uyarısı, Core sesleri, ayak sesi, müzik. Core bip hızı patlamaya yaklaştıkça artar.

### 14.9 Sunucu ve dağıtım ekleri
- WebSocket bağlantısı Firebase ID token ile sunucuda doğrulanır; uid istemci mesajından alınmaz.
- Dockerfile, sağlık kontrolü ucu ve tek instance için dağıtım rehberi hazırla; ücretli hizmet açmadan önce kullanıcıya maliyeti söyle.
- Protokol sürümü uyuşmazsa istemci güncelleme ekranı gösterir.

### 14.10 Oyun hissi kapısı (Aşama 1'de zorunlu)
- Ateş tepkisi aynı karede görülür: namlu parlaması, ses, geri tepme; isabette flaş ve hasar sayısı; öldürmede kısa vurgu.
- Aşama 1 sonunda dur ve kullanıcıdan telefonda oynayıp geri bildirim vermesini iste.
