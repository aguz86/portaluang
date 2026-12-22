import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { FaWhatsapp } from 'react-icons/fa6';
import { ChevronDown, LayoutDashboard, Settings, LogOut, Menu, X, Mail, MapPin } from 'lucide-react';
import { useGlobalSettings } from '../hooks/useGlobalSettings';
import { isSafeUrl } from '../utils/security';
import { checkIsAuthenticated, clearUserAuthSession } from '../utils/auth';
import { getUserProfile, saveSelectedPlan } from '../utils/subscription';
import { LanguageToggle, useLanguage } from '../i18n';
import { BrandLogo } from './BrandLogo';
import { SocialIcons } from './SocialIcons';
import { useSiteSettings } from '../hooks/useSiteSettings';
import { preloadRoute } from '../utils/preloadRoutes';

export const LandingLayout: React.FC<{ children: React.ReactNode; hideFooter?: boolean }> = ({ children, hideFooter = false }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings } = useGlobalSettings();
  const { t, lang } = useLanguage();
  const site = useSiteSettings();
  // Tagline custom admin: bukan string (angka/objek API) dulu crash
  // di BrandLogo tagline?.trim(); newline/kontrol/bidi/simbol saja
  // mengacaukan satu baris footer. Normalisasi sama brand: hanya
  // string, buang kontrol/format/bidi, rapatkan whitespace, wajib
  // huruf/angka, potong 80 code point; selain itu jargon bawaan.
  const cleanedTagline = Array.from(
    (typeof site.tagline === 'string' ? site.tagline : '')
      .normalize('NFKC')
      .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ).slice(0, 80).join('')
    // Potongan cap 80 bisa menyisakan combining mark/ZWJ yatim di
    // tepi (aksen tanpa huruf, emoji terbelah) — buang dari tepi.
    .replace(/^[\p{M}\u200D]+/u, '')
    .replace(/[\p{M}\u200D]+$/u, '')
    .trim();
  // Jargon bawaan varian apa pun dulu lolos jadi custom sehingga
  // mode EN tetap menampilkan Indonesia (atau sebaliknya): kapital/
  // tanda baca (v12), aksen "jelás", homoglyph Cyrillic/Greek,
  // small caps, leet "j3las", huruf berjarak/rapat tanpa spasi,
  // kata pengisi "dan/yang/and/the", urutan tertukar, huruf
  // berulang "tenanggg", frasa diulang ID+EN, typo 1-2 huruf (v13).
  // v14 menutup sisanya: urutan tertukar yang rapat/berjarak/
  // typo/di-ulang/campur ID+EN, pengisi "dengan/untuk/with/for",
  // homoglyph di luar peta lama (ɡ/т/к/м/η, Armenia, Cherokee,
  // Lisu, letterlike, modifier), leet simbol di antara huruf
  // ("u@ng") + digit 2/6/8/9, dan "rn"->m ("calrn rnoney").
  // Kanonis: buang aksen, lipat homoglyph/small-caps/leet ke
  // huruf Latin, huruf/angka saja, buang kata pengisi, gabung
  // tanpa spasi, rapatkan huruf berulang; lalu cocok persis,
  // anagram huruf persis (urutan apa pun, termasuk pengulangan
  // dan gabungan ID+EN), cocok urutan kata tertukar, pengulangan
  // frasa, atau jarak edit kecil dari jargon bawaan ID/EN.
  // Custom yang beda nyata ("...jelas sekali", separuh jargon,
  // "...uang tenangmu") tetap sah.
  const taglineFold: Record<string, string> = {
    а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', һ: 'h',
    в: 'b', г: 'r', д: 'd', з: 'e', к: 'k', м: 'm', н: 'h', п: 'n', т: 't', ф: 'o',
    ц: 'u', ш: 'w', щ: 'w', ъ: 'b', ы: 'b', ь: 'b', э: 'e', я: 'r',
    α: 'a', ε: 'e', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x', ι: 'i', κ: 'k', ν: 'v', μ: 'u',
    β: 'b', γ: 'y', δ: 'd', ζ: 'z', η: 'n', θ: 'o', λ: 'l', π: 'n', σ: 's', ς: 's',
    φ: 'o', ψ: 'y', ω: 'w', ϲ: 'c', ϵ: 'e', ϳ: 'j',
    ᴀ: 'a', ʙ: 'b', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ʜ: 'h', ɪ: 'i', ᴊ: 'j', ᴋ: 'k',
    ʟ: 'l', ᴍ: 'm', ɴ: 'n', ᴏ: 'o', ᴘ: 'p', ꞯ: 'q', ʀ: 'r', ꜱ: 's', ᴛ: 't', ᴜ: 'u', ᴠ: 'v',
    ᴡ: 'w', ʏ: 'y', ᴢ: 'z', ɑ: 'a', ı: 'i', ł: 'l', đ: 'd', ø: 'o',
    ɡ: 'g', ɩ: 'i', Ɩ: 'l', ʅ: 'l', ʃ: 's', ɞ: 'e', ꭺ: 'a', ɯ: 'm', ʈ: 't', ɬ: 'l',
    ɔ: 'o', ə: 'e', ɘ: 'e', ɵ: 'o', ʉ: 'u', ɦ: 'h', ʝ: 'j', ɟ: 'j', ʎ: 'y', ɲ: 'n',
    ŋ: 'g', ʋ: 'v', ɹ: 'r', ɾ: 'r', ʂ: 's', ʐ: 'z', ɕ: 'c', ʑ: 'z', ɖ: 'd', ɳ: 'n',
    ɭ: 'l', ɽ: 'r', ʁ: 'r', ħ: 'h', ŧ: 't', ɠ: 'g',
    ա: 'a', բ: 'b', գ: 'g', դ: 'd', ե: 'e', զ: 'z', է: 'e', ը: 'e', թ: 't', ժ: 'j',
    ի: 'i', լ: 'l', խ: 'x', ծ: 'c', կ: 'k', հ: 'h', ձ: 'd', ղ: 'r', ճ: 'c', մ: 'm',
    յ: 'y', ն: 'n', շ: 's', ո: 'n', չ: 'c', պ: 'p', ջ: 'j', ռ: 'r', ս: 'u', վ: 'v',
    տ: 't', ր: 'r', ց: 'c', ւ: 'v', փ: 'p', ք: 'q', օ: 'o', ֆ: 'f',
    Ꭺ: 'a', Ꮯ: 'c', Ꭼ: 'e', Ꮋ: 'h', Ꮝ: 's', Ꮦ: 't', Ᏺ: 'y',
    ꓮ: 'a', ꓐ: 'b', ꓚ: 'c', ꓓ: 'd', ꓔ: 'e', ꓕ: 'f', ꓖ: 'g', ꓗ: 'h', ꓙ: 'j', ꓟ: 'm',
    ꓠ: 'n', ꓳ: 'o', ꓘ: 'i', ꓡ: 'l', ꓑ: 'p', ꓒ: 'q', ꓤ: 'r', ꓢ: 's', ꓣ: 't', ꓴ: 'u', ꓦ: 'v', ꓪ: 'w',
    ꓫ: 'x', ꓬ: 'y', ꓭ: 'z',
    ℯ: 'e', ℊ: 'g', ℓ: 'l', ℴ: 'o', ℮: 'e', ℭ: 'c', ℌ: 'h', ℑ: 'i', ℜ: 'r', ℨ: 'z',
    ᵃ: 'a', ᵇ: 'b', ᶜ: 'c', ᵈ: 'd', ᵉ: 'e', ᶠ: 'f', ᵍ: 'g', ʰ: 'h', ⁱ: 'i', ʲ: 'j',
    ᵏ: 'k', ˡ: 'l', ᵐ: 'm', ⁿ: 'n', ᵒ: 'o', ᵖ: 'p', ʳ: 'r', ˢ: 's', ᵗ: 't', ᵘ: 'u',
    ᵛ: 'v', ʷ: 'w', ˣ: 'x', ʸ: 'y', ᶻ: 'z', ₐ: 'a', ₑ: 'e', ₕ: 'h', ᵢ: 'i', ⱼ: 'j',
    ₖ: 'k', ₗ: 'l', ₘ: 'm', ₙ: 'n', ₒ: 'o', ₚ: 'p', ᵣ: 'r', ₛ: 's', ₜ: 't', ᵤ: 'u',
    ᵥ: 'v', ₓ: 'x', ʊ: 'u', Ʊ: 'u',
    // v16: Cherokee kecil (input Cherokee besar ter-lowercase ke
    // supplement ini, jadi kunci besar v14 tidak pernah cocok),
    // Canadian syllabics, dan Georgian — dilipat ke huruf awal
    // transliterasinya agar kata jargon beraksara itu tertangkap.
    ꭰ: 'a', ꭱ: 'e', ꭲ: 'i', ꭳ: 'o', ꭴ: 'u', ꭵ: 'v', ꭶ: 'g', ꭷ: 'k', ꭸ: 'g', ꭹ: 'g',
    ꭻ: 'g', ꭼ: 'g', ꭽ: 'h', ꭾ: 'h', ꭿ: 'h', ꮀ: 'h', ꮁ: 'h', ꮂ: 'h', ꮃ: 'l',
    ꮄ: 'l', ꮅ: 'l', ꮆ: 'l', ꮇ: 'l', ꮈ: 'l', ꮉ: 'm', ꮊ: 'm', ꮋ: 'm', ꮌ: 'm', ꮍ: 'm',
    ꮎ: 'n', ꮏ: 'n', ꮐ: 'n', ꮑ: 'n', ꮒ: 'n', ꮓ: 'n', ꮔ: 'q', ꮕ: 'q', ꮖ: 'q', ꮗ: 'q',
    ꮘ: 'q', ꮙ: 'q', ꮚ: 's', ꮛ: 's', ꮜ: 's', ꮝ: 's', ꮞ: 's', ꮟ: 's', ꮠ: 'd', ꮡ: 'd',
    ꮢ: 'd', ꮣ: 'd', ꮤ: 'd', ꮥ: 'd', ꮦ: 't', ꮧ: 't', ꮨ: 't', ꮩ: 't', ꮪ: 't', ꮫ: 't',
    ꮬ: 'd', ꮭ: 'd', ꮮ: 'd', ꮯ: 'd', ꮰ: 'd', ꮱ: 'd', ꮲ: 'w', ꮳ: 'w', ꮴ: 'w', ꮵ: 'w',
    ꮶ: 'w', ꮷ: 'w', ꮸ: 'y', ꮹ: 'y', ꮺ: 'y', ꮻ: 'y', ꮼ: 'y', ꮽ: 'y',
    ᐊ: 'a', ᐁ: 'e', ᐃ: 'i', ᐅ: 'u', ᐸ: 'p', ᐯ: 'p', ᐱ: 'p', ᐳ: 'p', ᑕ: 't', ᑌ: 't',
    ᑎ: 't', ᑐ: 't', ᑲ: 'k', ᑫ: 'k', ᑭ: 'k', ᑯ: 'k', ᒐ: 'c', ᒉ: 'c', ᒋ: 'c', ᒍ: 'c',
    ᒪ: 'm', ᒣ: 'm', ᒥ: 'm', ᒧ: 'm', ᓇ: 'n', ᓀ: 'n', ᓂ: 'n', ᓄ: 'n', ᓴ: 's', ᓭ: 's',
    ᓯ: 's', ᓱ: 's', ᔭ: 'y', ᔦ: 'y', ᔨ: 'y', ᔪ: 'y', ᕋ: 'r', ᕃ: 'r', ᕆ: 'r', ᕈ: 'r',
    ᕙ: 'v', ᕓ: 'v', ᕕ: 'v', ᕗ: 'v', ᓐ: 'n', ᔅ: 's', ᑉ: 'p', ᒃ: 'k', ᒼ: 'm', ᓪ: 'l', ᕐ: 'r',
    ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k',
    ლ: 'l', მ: 'm', ნ: 'n', ო: 'o', პ: 'p', რ: 'r', ს: 's', ტ: 't', უ: 'u', ჰ: 'h',
    ⴀ: 'a', ⴁ: 'b', ⴂ: 'g', ⴃ: 'd', ⴄ: 'e', ⴅ: 'v', ⴆ: 'z', ⴇ: 't', ⴈ: 'i', ⴉ: 'k',
    ⴊ: 'l', ⴋ: 'm', ⴌ: 'n', ⴍ: 'o', ⴎ: 'p', ⴐ: 'r', ⴑ: 's', ⴒ: 't', ⴓ: 'u',
    // v17: Deseret (astral, sisa jujur v16) dilipat ke huruf Latin
    // terdekat; ng Deseret jadi g agar "tenang" terbaca "tenag"
    // (jarak edit 2 dari jargon, tertangkap taglineNear).
    𐐨: 'a', 𐐩: 'e', 𐐪: 'i', 𐐫: 'o', 𐐬: 'u', 𐐭: 'a', 𐐮: 'a', 𐐯: 'e',
    𐐰: 'i', 𐐱: 'o', 𐐲: 'u', 𐐳: 'a', 𐐴: 'a', 𐐵: 'o', 𐐶: 'w', 𐐷: 'y',
    𐐸: 'h', 𐐹: 'p', 𐐺: 'b', 𐐻: 't', 𐐼: 'd', 𐐽: 'c', 𐐾: 'j', 𐐿: 'k',
    𐑀: 'g', 𐑁: 'f', 𐑂: 'v', 𐑃: 't', 𐑄: 'd', 𐑅: 's', 𐑆: 'z', 𐑇: 's',
    𐑈: 'z', 𐑉: 'r', 𐑊: 'm', 𐑋: 'n', 𐑌: 'g', 𐑍: 'l',
    0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g',
    '@': 'a', $: 's', '€': 'e', '£': 'l', '¥': 'y', '¢': 'c', '+': 't', '!': 'i', '|': 'l',
  };
  // Leet simbol hanya di antara huruf/angka ("u@ng"); di tepi
  // ("jelas!!!", "promo $") tetap tanda baca biasa seperti v13.
  let taglineLeet = cleanedTagline.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  for (let i = 0; i < 3; i++) {
    taglineLeet = taglineLeet.replace(
      /([\p{L}\p{N}])([@$€£¥¢+!|])([\p{L}\p{N}])/gu,
      (_m, a, sym, b) => a + (taglineFold[sym] ?? sym) + b,
    );
  }
  const taglineFiller = new Set([
    'dan', 'and', 'yang', 'the', 'dengan', 'untuk', 'serta', 'juga',
    'bagi', 'dari', 'with', 'for', 'of', 'an', 'in', 'on', 'to', 'by',
    'di', 'ke',
    // v17: pengisi rapat yang dulu lolos ("uangtenangbuat...",
    // "calmmoneythrough...") ikut dibuang per token dan rapat.
    'buat', 'agar', 'supaya', 'biar', 'demi', 'guna', 'through', 'via',
    // v18: pengisi sambung lain yang dulu lolos ("uang tenang
    // sehingga/lalu/maka/pun/maupun keputusan jelas",
    // "calm money plus clear decisions").
    'sehingga', 'lalu', 'maka', 'pun', 'maupun', 'plus',
    // v20: pengisi sambung lain yang dulu lolos ("uang tenang
    // namun/tetapi/karena/jadi keputusan jelas", "calm money
    // however/thus/because/while clear decisions").
    'namun', 'tetapi', 'tapi', 'sedangkan', 'sementara', 'kemudian',
    'akhirnya', 'selanjutnya', 'sebelumnya', 'karena', 'sebab', 'jadi',
    'akibatnya', 'melainkan', 'padahal', 'walaupun', 'meskipun',
    'biarpun', 'kendati', 'asalkan', 'jika', 'kalau', 'apabila',
    'ketika', 'saat', 'setelah', 'sebelum', 'sejak', 'sampai', 'hingga',
    'sambil', 'seraya', 'beserta', 'bersama', 'sekaligus', 'adapun',
    'bahkan', 'justru', 'sebaliknya', 'sebetulnya', 'sebenarnya',
    'tentunya', 'pastinya', 'lagipula', 'apalagi', 'terutama',
    'khususnya', 'misalnya', 'yakni', 'yaitu', 'selain', 'kecuali',
    'termasuk', 'terhadap', 'tentang', 'mengenai', 'oleh', 'itu',
    'however', 'therefore', 'thus', 'hence', 'consequently',
    'furthermore', 'moreover', 'additionally', 'also', 'then', 'next',
    'finally', 'subsequently', 'previously', 'because', 'since', 'so',
    'yet', 'but', 'while', 'whereas', 'although', 'though', 'instead',
    'rather', 'otherwise', 'nevertheless', 'nonetheless', 'besides',
    'anyway', 'indeed', 'actually', 'meanwhile', 'together', 'along',
    'alongside', 'certainly', 'surely', 'definitely', 'perhaps',
    'maybe', 'probably', 'naturally', 'obviously', 'clearly', 'well',
    // v22: pengisi sambung/keterangan lain yang dulu lolos
    // ("uang tenang memang/ternyata/saja/walau keputusan jelas",
    // "calm money still/likewise/just clear decisions").
    'memang', 'ternyata', 'rupanya', 'seandainya', 'andaikan',
    'walau', 'meski', 'bila', 'manakala', 'tatkala', 'sembari',
    'saja', 'hanya', 'cuma', 'lagi', 'pula',
    'still', 'likewise', 'similarly', 'even', 'just', 'only',
    'regardless', 'anyhow',
    // v26: pengisi keterangan/sambung lain yang dulu lolos
    // ("uang tenang sesungguhnya/nyatanya/malah/nah keputusan
    // jelas", "calm money frankly/basically/ultimately clear
    // decisions"). Kata frekuensi always/never/now/very sengaja
    // tidak: custom sah "clear decisions always" tetap tampil.
    'sesungguhnya', 'sejatinya', 'nyatanya', 'konon', 'katanya',
    'kiranya', 'agaknya', 'sepertinya', 'tampaknya', 'rasanya',
    'mungkin', 'barangkali', 'entah', 'pokoknya', 'intinya',
    'singkatnya', 'kesimpulannya', 'ujungnya', 'hasilnya',
    'sebaiknya', 'seharusnya', 'hendaknya', 'semoga', 'untungnya',
    'sayangnya', 'herannya', 'anehnya', 'lucunya', 'ironisnya',
    'biasanya', 'umumnya', 'lazimnya', 'jelasnya', 'tegasnya',
    'ringkasnya', 'pendeknya', 'malah', 'malahan', 'terlebih',
    'utamanya', 'hakikatnya', 'dasarnya', 'nah', 'sih', 'dong',
    'deh', 'nih', 'kan',
    'frankly', 'honestly', 'literally', 'basically', 'essentially',
    'ultimately', 'eventually', 'conversely', 'correspondingly',
    'accordingly', 'notwithstanding', 'firstly', 'secondly',
    'thirdly', 'lastly', 'initially', 'originally', 'formerly',
    'recently', 'currently', 'presently', 'nowadays', 'usually',
    'generally', 'typically', 'normally', 'commonly', 'frequently',
    'occasionally', 'repeatedly', 'constantly', 'continuously',
    'gradually', 'suddenly', 'immediately', 'instantly', 'quickly',
    'slowly', 'carefully', 'easily', 'simply', 'merely', 'solely',
    'purely', 'truly', 'really', 'absolutely', 'totally',
    'completely', 'entirely', 'fully', 'quite', 'fairly', 'somewhat',
    'somehow',
    // v27: pengisi sambung/keterangan lain yang dulu lolos
    // ("uang tenang lantaran/sejujurnya/bagaimanapun keputusan
    // jelas", "calm money alternatively/particularly/overall
    // clear decisions"). Intensifier hampir/almost/sangat/
    // pretty dan frekuensi selalu/always/now sengaja tidak:
    // custom sah memakainya.
    'lantaran', 'berhubung', 'andaikata', 'seumpama', 'umpamanya',
    'misalkan', 'contohnya', 'ibaratnya', 'seolah', 'seakan',
    'bagaikan', 'sejujurnya', 'kebetulan', 'artinya', 'maksudnya',
    'bagaimanapun', 'karenanya', 'awalnya', 'mulanya', 'pertamanya',
    'keduanya', 'ketiganya', 'keempatnya', 'kelimanya',
    'alternatively', 'incidentally', 'overall', 'briefly',
    'specifically', 'particularly', 'especially', 'notably',
    'surprisingly', 'interestingly', 'importantly', 'evidently',
    'apparently', 'seemingly', 'presumably', 'admittedly',
    'undoubtedly', 'fourthly', 'fifthly', 'fundamentally',
    'broadly', 'largely',
  ]);
  const taglineRawTokens = taglineLeet
    // v17: /./gsu per code point agar aksara astral (Deseret)
    // tidak terbelah surrogate sebelum dilipat.
    .replace(/./gsu, (ch) => taglineFold[ch] ?? ch)
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    .split(' ')
    .filter(Boolean);
  // Huruf berjarak ("u a n g ...") token "a" adalah huruf frasa,
  // bukan kata pengisi; pengisi satu huruf hanya dibuang bila
  // token bukan dominan satu huruf.
  const taglineSpaced = taglineRawTokens.length >= 8
    && taglineRawTokens.filter((w) => w.length === 1).length >= taglineRawTokens.length / 2;
  const taglineTokens = taglineRawTokens.filter(
    (w) => !taglineFiller.has(w) && (taglineSpaced || w !== 'a'),
  );
  const taglineRapat = (v: string) => v.replace(/(.)\1+/g, '$1');
  const taglineJoined = taglineRapat(taglineTokens.join(''));
  const taglineSorted = taglineRapat([...taglineTokens].sort().join(''));
  // "rn" terbaca m, "vv" terbaca w ("calrn rnoney"); varian
  // alternatif saja agar "clear" asli tidak ikut berubah.
  const taglineAltTokens = taglineTokens.map((w) => w.replace(/rn/g, 'm').replace(/vv/g, 'w'));
  const taglineAltJoined = taglineRapat(taglineAltTokens.join(''));
  const taglineAltSorted = taglineRapat([...taglineAltTokens].sort().join(''));
  // v16: bentuk mentah tanpa rapat huruf berulang — anagram yang
  // huruf samanya berurutan ("aaaaeeeggjklnnnnpssttuuu", huruf
  // terurut/dikelompokkan) dulu hancur dirapatkan jadi pendek dan
  // lolos. Kata pengisi rapat di dalam satu token
  // ("uangtenangdankeputusanjelas", "calmmoneyandcleardecisions")
  // juga dulu lolos karena pengisi hanya dibuang per token;
  // varian tanpa pengisi hanya cocok bila sisanya persis/anagram/
  // nyaris jargon bawaan, jadi custom beda nyata tetap sah.
  const taglineRawJoined = taglineTokens.join('');
  const taglineAltRawJoined = taglineAltTokens.join('');
  const taglineStripFiller = (v: string) => v.replace(
    /bagaimanapun|alternatively|incidentally|particularly|specifically|surprisingly|interestingly|importantly|fundamentally|undoubtedly|keempatnya|pertamanya|keduanya|ketiganya|kelimanya|sejujurnya|kebetulan|berhubung|andaikata|seumpama|umpamanya|contohnya|ibaratnya|maksudnya|karenanya|lantaran|misalkan|bagaikan|artinya|awalnya|mulanya|seolah|seakan|especially|evidently|apparently|seemingly|presumably|admittedly|fourthly|fifthly|notably|overall|briefly|broadly|largely|sesungguhnya|kesimpulannya|seharusnya|sebaiknya|hendaknya|sepertinya|tampaknya|barangkali|singkatnya|ringkasnya|pendeknya|hakikatnya|ironisnya|untungnya|sayangnya|herannya|anehnya|lucunya|sejatinya|nyatanya|katanya|kiranya|agaknya|rasanya|mungkin|pokoknya|intinya|ujungnya|hasilnya|semoga|biasanya|umumnya|lazimnya|jelasnya|tegasnya|malahan|terlebih|utamanya|dasarnya|konon|entah|malah|nah|sih|dong|deh|nih|kan|correspondingly|notwithstanding|essentially|eventually|ultimately|conversely|accordingly|frequently|occasionally|repeatedly|constantly|continuously|immediately|nowadays|presently|currently|recently|originally|initially|formerly|firstly|secondly|thirdly|lastly|frankly|honestly|literally|basically|usually|generally|typically|normally|commonly|gradually|suddenly|instantly|quickly|slowly|carefully|easily|simply|merely|solely|purely|truly|really|absolutely|totally|completely|entirely|fully|quite|fairly|somewhat|somehow|sehingga|supaya|dengan|maupun|untuk|serta|through|juga|bagi|dari|yang|with|buat|agar|biar|demi|guna|lalu|maka|plus|dan|the|and|for|via|pun|selanjutnya|sebelumnya|akibatnya|sebaliknya|sebetulnya|sebenarnya|consequently|furthermore|additionally|nevertheless|nonetheless|sedangkan|sementara|kemudian|akhirnya|melainkan|walaupun|meskipun|khususnya|misalnya|termasuk|terhadap|mengenai|however|therefore|moreover|finally|subsequently|previously|because|although|instead|otherwise|meanwhile|alongside|certainly|definitely|naturally|obviously|clearly|tetapi|padahal|biarpun|kendati|asalkan|apabila|ketika|setelah|sebelum|hingga|sambil|seraya|beserta|bersama|sekaligus|adapun|bahkan|justru|tentunya|pastinya|lagipula|apalagi|terutama|selain|kecuali|tentang|namun|karena|sebab|jadi|kalau|sejak|sampai|yakni|yaitu|oleh|tapi|jika|saat|itu|thus|hence|also|then|next|since|while|whereas|though|rather|besides|anyway|indeed|actually|together|along|surely|perhaps|maybe|probably|well|seandainya|andaikan|ternyata|rupanya|manakala|similarly|likewise|regardless|tatkala|sembari|memang|anyhow|walau|meski|hanya|still|even|just|only|bila|saja|cuma|lagi|pula|so|yet|but/g, '',
  );
  const taglineNoFiller = taglineRapat(taglineStripFiller(taglineRawJoined));
  const taglineAltNoFiller = taglineRapat(taglineStripFiller(taglineAltRawJoined));
  const taglineRawNoFiller = taglineStripFiller(taglineRawJoined);
  const taglineEdit = (value: string, target: string) => {
    let prev = Array.from({ length: target.length + 1 }, (_, i) => i);
    for (let i = 1; i <= value.length; i++) {
      const cur = [i];
      for (let j = 1; j <= target.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (value[i - 1] === target[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[target.length];
  };
  const taglineNear = (value: string, target: string) =>
    Math.abs(value.length - target.length) <= 2 && taglineEdit(value, target) <= 2;
  // Urutan tertukar + typo: lebih ketat agar custom mirip yang
  // lebih panjang ("...uang tenangmu") tidak ikut tertolak.
  // Hanya bila tidak lebih panjang dari target: tambahan huruf
  // di urutan tertukar ("...uang tenangmu") adalah custom sah,
  // bukan typo; substitusi/hilang huruf tetap tertangkap.
  const taglineNearSorted = (value: string, target: string) =>
    value.length <= target.length
    && target.length - value.length <= 2
    && taglineEdit(value, target) <= 2;
  // Anagram huruf persis: urutan kata/huruf apa pun, rapat atau
  // berjarak, termasuk frasa diulang dan gabungan ID+EN.
  const taglineCounts = (v: string) => {
    const m = new Map<string, number>();
    for (const ch of v) m.set(ch, (m.get(ch) ?? 0) + 1);
    return m;
  };
  const taglineAnagram = (value: string, target: string) => {
    if (!value || value.length % target.length !== 0) return false;
    const k = value.length / target.length;
    const vc = taglineCounts(value);
    const tc = taglineCounts(target);
    if (vc.size !== tc.size) return false;
    for (const [ch, n] of tc) if (vc.get(ch) !== n * k) return false;
    return true;
  };
  // v16: anagram nyaris — huruf diacak plus sampai 2 huruf
  // diganti/hilang (selisih multiset huruf <= 4). Jarak edit
  // huruf terurut melewatkan 2 substitusi karena urutan
  // bergeser; hitungan huruf tidak. Tidak boleh lebih panjang
  // dari target agar custom mirip yang lebih panjang
  // ("...uang tenangmu") tetap sah seperti v14.
  // v17: diperlebar ke 3 huruf hilang/substitusi (selisih <= 6,
  // kurang panjang <= 3); anagram terurut yang hilang 3 huruf
  // dulu lolos. Custom lebih panjang tetap dilindungi.
  // v18: diperlebar ke 4 huruf (selisih <= 8, kurang <= 4);
  // anagram EN terurut hilang 4 huruf dulu lolos.
  // v20: hilang 5 huruf murni ikut tertangkap (kurang <= 5
  // hanya bila selisih multiset <= 6); selisih <= 10 penuh
  // menelan custom sah "Sehingga keuanganmu rapi dan tenang"
  // (selisih 10, kurang 4), jadi substitusi 5 huruf dulu sisa.
  // v22: substitusi 5 huruf murni (panjang sama, selisih
  // multiset <= 10) ikut tertangkap; custom kurang panjang
  // tetap dibatasi selisih <= 8/6 seperti v20.
  const taglineAnagramNear = (value: string, target: string) => {
    if (!value || value.length > target.length || target.length - value.length > 5) return false;
    const vc = taglineCounts(value);
    const tc = taglineCounts(target);
    let diff = 0;
    for (const ch of new Set([...vc.keys(), ...tc.keys()])) {
      diff += Math.abs((vc.get(ch) ?? 0) - (tc.get(ch) ?? 0));
      const kurang = target.length - value.length;
      // v26: substitusi 6 huruf panjang sama (selisih <= 12)
      // dulu lolos; kurang panjang tetap dibatasi 8/6.
      // v27: substitusi 7 huruf EN panjang sama (selisih
      // <= 14) dulu lolos.
      if (diff > (kurang === 0 ? 14 : kurang > 4 ? 6 : 8)) return false;
    }
    return diff > 0;
  };
  // v17: anagram + kata pengisi yang hurufnya tercampur acak/
  // terurut ("aaaaadeeeggjklnnnnnpssttuuu" = jargon ID + huruf
  // "dan" terurut). Sisa huruf sesudah dikurangi target harus
  // persis huruf satu-dua kata pengisi; custom beda nyata yang
  // sisanya bukan pengisi tetap sah.
  const taglineFillerWords = [
    'dan', 'yang', 'dengan', 'untuk', 'serta', 'juga', 'bagi', 'dari',
    'buat', 'agar', 'supaya', 'biar', 'demi', 'guna',
    'and', 'the', 'with', 'for', 'through', 'via',
    // v18: pengisi sambung baru ikut sisa anagram.
    'sehingga', 'lalu', 'maka', 'pun', 'maupun', 'plus',
    // v20: pengisi sambung lain ikut sisa anagram ("uang tenang
    // namun keputusan jelas" hurufnya tercampur/terurut).
    'namun', 'tetapi', 'tapi', 'sedangkan', 'sementara', 'kemudian',
    'akhirnya', 'selanjutnya', 'sebelumnya', 'karena', 'sebab', 'jadi',
    'akibatnya', 'melainkan', 'padahal', 'walaupun', 'meskipun',
    'biarpun', 'kendati', 'asalkan', 'jika', 'kalau', 'apabila',
    'ketika', 'saat', 'setelah', 'sebelum', 'sejak', 'sampai', 'hingga',
    'sambil', 'seraya', 'beserta', 'bersama', 'sekaligus', 'adapun',
    'bahkan', 'justru', 'sebaliknya', 'sebetulnya', 'sebenarnya',
    'tentunya', 'pastinya', 'lagipula', 'apalagi', 'terutama',
    'khususnya', 'misalnya', 'yakni', 'yaitu', 'selain', 'kecuali',
    'termasuk', 'terhadap', 'tentang', 'mengenai', 'oleh', 'itu',
    'however', 'therefore', 'thus', 'hence', 'consequently',
    'furthermore', 'moreover', 'additionally', 'also', 'then', 'next',
    'finally', 'subsequently', 'previously', 'because', 'since', 'so',
    'yet', 'but', 'while', 'whereas', 'although', 'though', 'instead',
    'rather', 'otherwise', 'nevertheless', 'nonetheless', 'besides',
    'anyway', 'indeed', 'actually', 'meanwhile', 'together', 'along',
    'alongside', 'certainly', 'surely', 'definitely', 'perhaps',
    'maybe', 'probably', 'naturally', 'obviously', 'clearly', 'well',
    // v22: pengisi sambung/keterangan lain yang dulu lolos
    // ("uang tenang memang/ternyata/saja/walau keputusan jelas",
    // "calm money still/likewise/just clear decisions").
    'memang', 'ternyata', 'rupanya', 'seandainya', 'andaikan',
    'walau', 'meski', 'bila', 'manakala', 'tatkala', 'sembari',
    'saja', 'hanya', 'cuma', 'lagi', 'pula',
    'still', 'likewise', 'similarly', 'even', 'just', 'only',
    'regardless', 'anyhow',
    // v26: pengisi keterangan/sambung lain yang dulu lolos
    // ("uang tenang sesungguhnya/nyatanya/malah/nah keputusan
    // jelas", "calm money frankly/basically/ultimately clear
    // decisions"). Kata frekuensi always/never/now/very sengaja
    // tidak: custom sah "clear decisions always" tetap tampil.
    'sesungguhnya', 'sejatinya', 'nyatanya', 'konon', 'katanya',
    'kiranya', 'agaknya', 'sepertinya', 'tampaknya', 'rasanya',
    'mungkin', 'barangkali', 'entah', 'pokoknya', 'intinya',
    'singkatnya', 'kesimpulannya', 'ujungnya', 'hasilnya',
    'sebaiknya', 'seharusnya', 'hendaknya', 'semoga', 'untungnya',
    'sayangnya', 'herannya', 'anehnya', 'lucunya', 'ironisnya',
    'biasanya', 'umumnya', 'lazimnya', 'jelasnya', 'tegasnya',
    'ringkasnya', 'pendeknya', 'malah', 'malahan', 'terlebih',
    'utamanya', 'hakikatnya', 'dasarnya', 'nah', 'sih', 'dong',
    'deh', 'nih', 'kan',
    'frankly', 'honestly', 'literally', 'basically', 'essentially',
    'ultimately', 'eventually', 'conversely', 'correspondingly',
    'accordingly', 'notwithstanding', 'firstly', 'secondly',
    'thirdly', 'lastly', 'initially', 'originally', 'formerly',
    'recently', 'currently', 'presently', 'nowadays', 'usually',
    'generally', 'typically', 'normally', 'commonly', 'frequently',
    'occasionally', 'repeatedly', 'constantly', 'continuously',
    'gradually', 'suddenly', 'immediately', 'instantly', 'quickly',
    'slowly', 'carefully', 'easily', 'simply', 'merely', 'solely',
    'purely', 'truly', 'really', 'absolutely', 'totally',
    'completely', 'entirely', 'fully', 'quite', 'fairly', 'somewhat',
    'somehow',
    // v27: pengisi sambung/keterangan lain yang dulu lolos
    // ("uang tenang lantaran/sejujurnya/bagaimanapun keputusan
    // jelas", "calm money alternatively/particularly/overall
    // clear decisions"). Intensifier hampir/almost/sangat/
    // pretty dan frekuensi selalu/always/now sengaja tidak:
    // custom sah memakainya.
    'lantaran', 'berhubung', 'andaikata', 'seumpama', 'umpamanya',
    'misalkan', 'contohnya', 'ibaratnya', 'seolah', 'seakan',
    'bagaikan', 'sejujurnya', 'kebetulan', 'artinya', 'maksudnya',
    'bagaimanapun', 'karenanya', 'awalnya', 'mulanya', 'pertamanya',
    'keduanya', 'ketiganya', 'keempatnya', 'kelimanya',
    'alternatively', 'incidentally', 'overall', 'briefly',
    'specifically', 'particularly', 'especially', 'notably',
    'surprisingly', 'interestingly', 'importantly', 'evidently',
    'apparently', 'seemingly', 'presumably', 'admittedly',
    'undoubtedly', 'fourthly', 'fifthly', 'fundamentally',
    'broadly', 'largely',
  ];
  // v22: sisa huruf pengisi dicek partisi 1-5 kata pengisi
  // (v20 hanya 1-4; anagram + lima pengisi dulu lolos).
  // v20: sisa huruf pengisi dicek partisi 1-4 kata pengisi
  // (v18 hanya 1-3 kata dan set sisanya dibangun kubik dari
  // daftar kata; daftar v20 jauh lebih panjang sehingga set
  // kubik/kuartik meledakkan render). DFS memilih kata yang
  // memuat huruf pertama sisa, memo keadaan gagal, sisa > 48
  // huruf langsung bukan pengisi.
  const taglineSubtractSorted = (rest: string, opt: string) => {
    let i = 0;
    let j = 0;
    let out = '';
    while (i < rest.length) {
      if (j < opt.length && rest[i] === opt[j]) { i++; j++; }
      else if (j < opt.length && rest[i] > opt[j]) return null;
      else { out += rest[i]; i++; }
    }
    return j === opt.length ? out : null;
  };
  const taglineFillerOptions = [...new Set(
    taglineFillerWords.map((w) => [...w].sort().join('')),
  )].sort((a, b) => b.length - a.length);
  // Rangka pengisi dibatasi kata sambung inti: rangka kata
  // pengisi kecil v20 ("so" -> s, "kalau" -> kl) membuat sisa
  // rangka custom sah ("...jelas sekali" -> skl) ikut terbaca
  // pengisi, jadi daftar v20 penuh tidak dipakai di sini.
  const taglineSkeletonOptions = [...new Set(
    ['dan', 'yang', 'dengan', 'untuk', 'serta', 'juga', 'bagi', 'dari',
      'buat', 'agar', 'supaya', 'biar', 'demi', 'guna',
      'and', 'the', 'with', 'for', 'through', 'via',
      'sehingga', 'lalu', 'maka', 'pun', 'maupun', 'plus',
      'namun', 'tetapi', 'karena', 'jadi', 'malah', 'however', 'because',
      'while', 'also']
      .map((w) => [...w.replace(/[aeiou]/g, '')].sort().join(''))
      .filter(Boolean),
  )].sort((a, b) => b.length - a.length);
  const taglineFillerPartition = (rest: string, options: string[], maxWords: number) => {
    if (!rest || rest.length > 48) return false;
    const maxLen = options[0]?.length ?? 0;
    const seen = new Set();
    // v22: anggaran simpul agar sisa adversarial panjang
    // (custom panjang) tidak membekukan render.
    let nodes = 0;
    const dfs = (cur: string, left: number) => {
      if (++nodes > 200) return false;
      if (!cur) return true;
      if (!left || cur.length > left * maxLen) return false;
      const key = `${left}:${cur}`;
      if (seen.has(key)) return false;
      for (const opt of options) {
        if (opt.length > cur.length || !opt.includes(cur[0])) continue;
        const next = taglineSubtractSorted(cur, opt);
        if (next !== null && dfs(next, left - 1)) return true;
      }
      seen.add(key);
      return false;
    };
    return dfs([...rest].sort().join(''), maxWords);
  };
  const taglineAnagramFiller = (value: string, target: string) => {
    if (!value || value.length <= target.length) return false;
    const vc = taglineCounts(value);
    const tc = taglineCounts(target);
    let rest = '';
    for (const ch of new Set([...vc.keys(), ...tc.keys()])) {
      const d = (vc.get(ch) ?? 0) - (tc.get(ch) ?? 0);
      if (d < 0) return false;
      rest += ch.repeat(d);
    }
    // v26: anagram + enam pengisi dulu lolos (v22 maks lima).
    // v27: anagram + tujuh pengisi dulu lolos.
    return taglineFillerPartition(rest, taglineFillerOptions, 7);
  };
  // v18: anagram + pengisi + satu huruf jargon diganti
  // (defisit 1, surplus = huruf pengisi + 1 huruf pengganti)
  // dulu lolos karena anagramFiller menolak defisit apa pun.
  // v20: defisit 2 huruf + pengisi juga dulu lolos.
  // v22: defisit 3 huruf + pengisi juga dulu lolos. Huruf
  // pengisi bisa menutup huruf jargon yang hilang (sisa
  // "dnxxx" untuk pengisi "dan" + pengganti "xxx": huruf "a"
  // pengisi tertutup huruf "a" jargon yang diganti), jadi
  // partisi pengisi diizinkan sampai defisit huruf wildcard
  // (huruf pengisi yang tertutup) dan sisa akhir sampai
  // defisit huruf (huruf pengganti).
  const taglineAnagramFillerNear = (value: string, target: string) => {
    if (!value || value.length <= target.length) return false;
    const vc = taglineCounts(value);
    const tc = taglineCounts(target);
    let rest = '';
    let deficit = 0;
    for (const ch of new Set([...vc.keys(), ...tc.keys()])) {
      const d = (vc.get(ch) ?? 0) - (tc.get(ch) ?? 0);
      if (d < 0) deficit -= d;
      else rest += ch.repeat(d);
    }
    // Defisit bersih 0 sengaja tidak: wildcard akan menelan
    // custom sah "...jelas sekali" (sisa "sekali" nyaris
    // pengisi "selain"); substitusi yang tertutup penuh
    // pengisi tetap sisa jujur.
    // v26: defisit 4 huruf + pengisi dulu lolos (v22 maks 3).
    // v27: defisit 6 huruf EN + pengisi dulu lolos
    // (defisit 5 ternyata sudah tertangkap jalur lain v26).
    if (deficit < 1 || deficit > 6 || !rest) return false;
    const sorted = [...rest].sort().join('');
    // Partisi 1-7 pengisi dengan wildcard: kata pengisi boleh
    // kekurangan sampai 6 huruf dari sisa (tertutup huruf
    // jargon yang diganti), sisa akhir sampai 3 huruf (huruf
    // pengganti), dan sisa akhir - wildcard harus sama defisit
    // bersih (panjang pengisi = selisih panjang nilai-target).
    // Memo keadaan gagal.
    const maxLen = taglineFillerOptions[0]?.length ?? 0;
    // Panjang total pengisi persis selisih panjang nilai-target;
    // kata dipilih tak-naik panjangnya (kombinasi, bukan
    // permutasi) agar sisa panjang tidak meledakkan pencarian.
    const fillerLen = rest.length - deficit;
    if (fillerLen < 2 || fillerLen > 7 * maxLen) return false;
    const seen = new Set();
    // Anggaran simpul: sisa adversarial panjang tidak boleh
    // membekukan render; pencarian yang kehabisan anggaran
    // dianggap bukan bawaan (sisa jujur).
    let nodes = 0;
    const dfs = (cur: string, left: number, wild: number, lenLeft: number, start: number) => {
      if (++nodes > 250) return false;
      if (left < 7 && !lenLeft && cur.length <= deficit + 6
        && cur.length - (6 - wild) === deficit) return true;
      if (!left || !lenLeft || cur.length > lenLeft + 6) return false;
      const key = `${left}:${wild}:${lenLeft}:${start}:${cur}`;
      if (seen.has(key)) return false;
      for (let oi = start; oi < taglineFillerOptions.length; oi++) {
        const opt = taglineFillerOptions[oi];
        if (opt.length > lenLeft || opt.length > cur.length + wild) continue;
        // Sisa kata sesudah ini tidak bisa mengisi lenLeft bila
        // kata terpanjang yang boleh (opt ini) terlalu pendek.
        if (opt.length * left < lenLeft) break;
        let i = 0;
        let j = 0;
        let missing = 0;
        let next = '';
        while (i < cur.length) {
          if (j < opt.length && cur[i] === opt[j]) { i++; j++; }
          else if (j < opt.length && cur[i] > opt[j]) { missing++; j++; }
          else { next += cur[i]; i++; }
        }
        missing += opt.length - j;
        if (missing > wild) continue;
        if (dfs(next, left - 1, wild - missing, lenLeft - opt.length, oi)) return true;
      }
      seen.add(key);
      return false;
    };
    return dfs(sorted, 7, 6, fillerLen, 0);
  };
  // v18: rangka konsonan + sisa rangka pengisi ("ung tnng dn
  // kptsn jls", rangka terurut + "dn") dulu lolos.
  const taglineSkeletonFiller = (value: string, target: string) => {
    if (!value || value.length <= target.length) return false;
    const vc = taglineCounts(value);
    const tc = taglineCounts(target);
    let rest = '';
    for (const ch of new Set([...vc.keys(), ...tc.keys()])) {
      const d = (vc.get(ch) ?? 0) - (tc.get(ch) ?? 0);
      if (d < 0) return false;
      rest += ch.repeat(d);
    }
    // v20: rangka + tiga pengisi (v18 hanya dua).
    // v22: rangka + empat pengisi dulu lolos.
    // v26: rangka + lima pengisi dulu lolos.
    // v27: rangka + enam pengisi dulu lolos.
    return taglineFillerPartition(rest, taglineSkeletonOptions, 6);
  };
  // v17: singkatan vokal hilang (sisa jujur v16) — rangka
  // konsonan "ung tnng kptsn jls" / terurut "ggjklnnnnpsstt"
  // dulu lolos. Rangka nilai harus persis/anagram rangka
  // jargon (atau rangka + huruf pengisi); custom yang rangka
  // konsonannya beda tetap sah.
  const taglineSkeleton = (v: string) => v.replace(/[aeiou]/g, '');
  // v17: frasa diulang yang terpotong cap 80 code point
  // (4x jargon = 96 huruf) dulu lolos karena potongannya bukan
  // kelipatan utuh. Nilai yang merupakan awalan pengulangan
  // jargon dan sisa ulangannya cukup panjang dianggap bawaan.
  const taglineRepeatPrefix = (value: string, target: string) =>
    value.length >= target.length + Math.ceil(target.length / 2)
    && target.repeat(Math.ceil(value.length / target.length)).startsWith(value);
  // v18: ulangan jargon + pengisi yang terpotong cap 80
  // ("(uangtenangkeputusanjelasdan)" x3 = 81 huruf) dulu lolos.
  const taglineRepeatFillerPrefix = (value: string, target: string) =>
    ['dan', 'yang', 'dengan', 'sehingga', 'namun', 'tetapi', 'karena',
      'jadi', 'memang', 'walau', 'meski', 'sesungguhnya', 'nyatanya',
      'malah', 'and', 'the', 'with', 'plus', 'however', 'because',
      'while', 'also', 'still', 'frankly', 'honestly', 'basically',
      'ultimately', 'eventually', 'bagaimanapun', 'sejujurnya',
      'lantaran', 'berhubung', 'alternatively', 'incidentally',
      'particularly', 'specifically']
      .some((f) => taglineRepeatPrefix(value, target + f)
        || taglineRepeatPrefix(value, f + target));
  // Target EN bentuk rapat: "calm"+"money" m ganda jadi satu.
  const taglineId = 'uangtenangkeputusanjelas';
  const taglineEn = 'calmoneycleardecisions';
  const taglineEnRaw = 'calmmoneycleardecisions';
  const taglineSortedId = 'jelaskeputusantenanguang';
  const taglineSortedEn = 'calmcleardecisionsmoney';
  const taglineChars = [...taglineJoined].sort().join('');
  const taglineAltChars = [...taglineAltJoined].sort().join('');
  const isDefaultTagline = taglineJoined === taglineId
    || taglineJoined === taglineEn
    || taglineAltJoined === taglineId
    || taglineAltJoined === taglineEn
    || taglineSorted === taglineSortedId
    || taglineSorted === taglineSortedEn
    || taglineAltSorted === taglineSortedId
    || taglineAltSorted === taglineSortedEn
    || /^(uangtenangkeputusanjelas|calmoneycleardecisions)+$/.test(taglineJoined)
    || taglineAnagram(taglineJoined, taglineId)
    || taglineAnagram(taglineJoined, taglineEn)
    || taglineAnagram(taglineJoined, taglineId + taglineEn)
    || taglineAnagram(taglineAltJoined, taglineId)
    || taglineAnagram(taglineAltJoined, taglineEn)
    || taglineNear(taglineJoined, taglineId)
    || taglineNear(taglineJoined, taglineEn)
    || taglineNear(taglineAltJoined, taglineId)
    || taglineNear(taglineAltJoined, taglineEn)
    || taglineNearSorted(taglineSorted, taglineSortedId)
    || taglineNearSorted(taglineSorted, taglineSortedEn)
    || taglineNearSorted(taglineAltSorted, taglineSortedId)
    || taglineNearSorted(taglineAltSorted, taglineSortedEn)
    || taglineNearSorted(taglineChars, [...taglineId].sort().join(''))
    || taglineNearSorted(taglineChars, [...taglineEn].sort().join(''))
    || taglineNearSorted(taglineAltChars, [...taglineId].sort().join(''))
    || taglineNearSorted(taglineAltChars, [...taglineEn].sort().join(''))
    // v16: anagram mentah huruf terurut/dikelompokkan, anagram
    // nyaris (acak + <=2 huruf beda), dan pengisi rapat.
    || taglineAnagram(taglineRawJoined, taglineId)
    || taglineAnagram(taglineRawJoined, taglineEnRaw)
    || taglineAnagram(taglineRawJoined, taglineId + taglineEnRaw)
    || taglineAnagram(taglineAltRawJoined, taglineId)
    || taglineAnagram(taglineAltRawJoined, taglineEnRaw)
    || taglineAnagramNear(taglineRawJoined, taglineId)
    || taglineAnagramNear(taglineRawJoined, taglineEnRaw)
    || taglineAnagramNear(taglineAltRawJoined, taglineId)
    || taglineAnagramNear(taglineAltRawJoined, taglineEnRaw)
    || taglineNoFiller === taglineId
    || taglineNoFiller === taglineEn
    || taglineAltNoFiller === taglineId
    || taglineAltNoFiller === taglineEn
    || taglineAnagram(taglineNoFiller, taglineId)
    || taglineAnagram(taglineNoFiller, taglineEn)
    || taglineAnagram(taglineRawNoFiller, taglineId)
    || taglineAnagram(taglineRawNoFiller, taglineEnRaw)
    || taglineAnagramNear(taglineRawNoFiller, taglineId)
    || taglineAnagramNear(taglineRawNoFiller, taglineEnRaw)
    || taglineNear(taglineNoFiller, taglineId)
    || taglineNear(taglineNoFiller, taglineEn)
    // v17: anagram + huruf pengisi tercampur, rangka konsonan
    // vokal hilang, dan ulangan terpotong cap 80.
    || taglineAnagramFiller(taglineRawJoined, taglineId)
    || taglineAnagramFiller(taglineRawJoined, taglineEnRaw)
    || taglineAnagramFiller(taglineRawJoined, taglineId + taglineEnRaw)
    || taglineAnagramFiller(taglineAltRawJoined, taglineId)
    || taglineAnagramFiller(taglineAltRawJoined, taglineEnRaw)
    || taglineAnagram(taglineSkeleton(taglineRawJoined), taglineSkeleton(taglineId))
    || taglineAnagram(taglineSkeleton(taglineRawJoined), taglineSkeleton(taglineEnRaw))
    || taglineAnagram(taglineSkeleton(taglineAltRawJoined), taglineSkeleton(taglineId))
    || taglineAnagram(taglineSkeleton(taglineAltRawJoined), taglineSkeleton(taglineEnRaw))
    || taglineAnagram(taglineSkeleton(taglineRawNoFiller), taglineSkeleton(taglineId))
    || taglineAnagram(taglineSkeleton(taglineRawNoFiller), taglineSkeleton(taglineEnRaw))
    || taglineRepeatPrefix(taglineJoined, taglineId)
    || taglineRepeatPrefix(taglineJoined, taglineEn)
    || taglineRepeatPrefix(taglineRawJoined, taglineId)
    || taglineRepeatPrefix(taglineRawJoined, taglineEnRaw)
    // v18: anagram + tiga pengisi / pengisi baru, substitusi
    // satu huruf + pengisi, rangka + pengisi, ulangan +
    // pengisi terpotong cap 80.
    || taglineAnagramFillerNear(taglineRawJoined, taglineId)
    || taglineAnagramFillerNear(taglineRawJoined, taglineEnRaw)
    || taglineAnagramFillerNear(taglineAltRawJoined, taglineId)
    || taglineAnagramFillerNear(taglineAltRawJoined, taglineEnRaw)
    || taglineSkeletonFiller(taglineSkeleton(taglineRawJoined), taglineSkeleton(taglineId))
    || taglineSkeletonFiller(taglineSkeleton(taglineRawJoined), taglineSkeleton(taglineEnRaw))
    || taglineSkeletonFiller(taglineSkeleton(taglineAltRawJoined), taglineSkeleton(taglineId))
    || taglineSkeletonFiller(taglineSkeleton(taglineAltRawJoined), taglineSkeleton(taglineEnRaw))
    || taglineRepeatFillerPrefix(taglineJoined, taglineId)
    || taglineRepeatFillerPrefix(taglineJoined, taglineEn)
    || taglineRepeatFillerPrefix(taglineRawJoined, taglineId)
    || taglineRepeatFillerPrefix(taglineRawJoined, taglineEnRaw);
  const customTagline = cleanedTagline && !isDefaultTagline && /[\p{L}\p{N}]/u.test(cleanedTagline)
    ? cleanedTagline
    : undefined;
  const socials = Array.isArray(site.socials) ? site.socials : [];
  // Float "Hubungi Admin" wajib menuju nomor/chat admin: wa.me tanpa
  // nomor, whatsapp.com polos/download, channel, katalog, dan undangan
  // grup hanya membuka halaman depan/channel (bukan chat) sehingga
  // ditolak di float (ikon footer SocialIcons boleh menampilkannya).
  // Entri tidak sah dilewati agar entri sah berikutnya tetap tampil.
  let whatsapp: string | undefined;
  for (const s of socials) {
    // Samakan normalisasi SocialIcons: platform kapital ("WhatsApp")
    // dulu membuat float hilang, active string "false" yang truthy
    // membuat float tetap tampil walau admin menonaktifkan.
    const rawPlatform: unknown = s?.platform;
    const rawActive: unknown = s?.active;
    // Alias platform lama ("WA", "Whats-App", "Whats App") selaras
    // SocialIcons; dulu float hilang walau ikon footer tampil.
    // Rentang strip lama \u2060-\uFEFF menelan hampir semua
    // aksara (mis. huruf Han), jadi platform "whatsapp<Han>" dan
    // active "true<Han>" terbaca sah di float padahal ikon
    // SocialIcons menolaknya. Samakan set karakter format
    // dengan stripFormat SocialIcons.
    const stripWaFormat = (v: string) => v
      .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/gu, '');
    // Digit non-Latin nomor WA (Arab-Indic/Devanagari/Bengali/
    // Thai) selaras SocialIcons: dulu terstrip \D sehingga
    // float hilang padahal nomor yang sama.
    const normalizeWaDigits = (v: string) => v
      .replace(/[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/g, (ch) => {
        const c = ch.charCodeAt(0);
        const base = c >= 0x0E50 ? 0x0E50 : c >= 0x09E6 ? 0x09E6
          : c >= 0x0966 ? 0x0966 : c >= 0x06F0 ? 0x06F0 : 0x0660;
        return String(c - base);
      });
    // URL salin-tempel terbungkus kurung/kutip/markdown/kode/
    // penekanan/daftar atau
    // ber-tanda-baca akhir kalimat selaras ikon SocialIcons
    // v70: dulu float hilang walau ikon tampil (atau keduanya
    // hilang) untuk tempelan yang sama. Query/fragment tidak
    // dipotong tanda bacanya (?text= bisa sah berakhir titik).
    const unwrapCopiedUrl = (v: string): string => {
      let s = v.trim();
      const pairs: Record<string, string> = {
        '(': ')', '[': ']', '<': '>', '"': '"', "'": "'",
        '\u201C': '\u201D', '\u2018': '\u2019', '`': '`',
        '\u00AB': '\u00BB', '\u2039': '\u203A', '{': '}',
        '\u3010': '\u3011', '\u300C': '\u300D', '\u300E': '\u300F',
        '\u3008': '\u3009', '\u300A': '\u300B',
      };
      for (let i = 0; i < 8; i += 1) {
        // Tempelan HTML dari editor/dokumen
        // (<a href="url">IG</a>) dan markdown berjudul
        // ([IG](url "judul")) dulu gagal parse sehingga
        // ikon+float hilang; ambil href/url-nya saja,
        // allowlist host + aturan profil/nomor di bawah
        // tetap menolak host penyamar. Bentuk markdown
        // lama ber-spasi (nomor WA berformat) tetap jalan
        // lewat pola cadangan sesudah pola berjudul.
        const anchor = s.match(/^<a\s[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>.*<\/a>$/is);
        if (anchor) { s = (anchor[1] || anchor[2] || anchor[3]).replace(/&amp;/gi, '&').trim(); continue; }
        // Badge/gambar markdown salin README/dokumen
        // ([![IG](badge)](url), ![IG](url)) dulu gagal parse /
        // URL badge yang tertangkap sehingga ikon+float hilang
        // atau menuju gambar. Ambil URL luar/gambarnya saja;
        // allowlist host + aturan profil/nomor tetap menolak
        // host penyamar.
        const mdBadge = s.match(/^\[!\[[^\]]*\]\([^)]*\)\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?\s*\)$/s)
          || s.match(/^\[!\[[^\]]*\]\([^)]*\)\]\((.+)\)$/s);
        if (mdBadge) { s = (mdBadge[1] || mdBadge[2]).trim(); continue; }
        const mdImage = s.match(/^!\[[^\]]*\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:\"[^\"]*\"|'[^']*'|\([^)]*\)))?\s*\)$/s)
          || s.match(/^!\[[^\]]*\]\((.+)\)$/s);
        if (mdImage) { s = (mdImage[1] || mdImage[2]).trim(); continue; }
        const mdTitle = s.match(/^\[[^\]]*\]\(\s*(?:<([^>]+)>|(\S+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)$/s);
        if (mdTitle) { s = (mdTitle[1] || mdTitle[2]).trim(); continue; }
        const md = s.match(/^\[[^\]]*\]\((.+)\)$/s);
        if (md) { s = md[1].trim(); continue; }
        // Label awalan salin daftar bio/chat ("Instagram: url",
        // "WA - wa.me/<nomor>", emoji + url), label ekor
        // ("url (Instagram)"), dan BBCode forum
        // ([url=url]IG[/url], [url]url[/url]) dulu gagal parse
        // sehingga ikon+float hilang. Label hanya dilepas bila
        // sisanya berbentuk URL/host bertitik dan labelnya bukan
        // skema, jadi teks bebas ("Catatan: halo dunia") utuh;
        // allowlist host + aturan profil/nomor tetap menolak
        // host penyamar. &amp; telanjang dari salin HTML di
        // query (?text=a&amp;b) didekode sama bentuk anchor.
        const urlShaped = (t: string) => /^(?:https?:\/\/|\/\/|\[[^\]]*\]\(|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$))/i.test(t);
        // Tempelan terstruktur dari ekspor kontak/CMS/spreadsheet:
        // JSON ({"instagram":"url"}), XML (<url>url</url>), vCard
        // (URL;TYPE=INSTAGRAM:url / X-SOCIALPROFILE;type=...:url),
        // label dan URL beda baris, definisi referensi markdown,
        // URL utuh ter-encode persen, dan entitas HTML di skema
        // (https&#58;//...) dulu gagal parse sehingga ikon+float
        // hilang. Hanya kandidat berbentuk URL yang diambil;
        // allowlist host + aturan profil/nomor tetap menolak
        // host penyamar, teks bebas tidak jadi tautan.
        const urlCandidate = (t: string) => urlShaped(t.trim()
          .replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))
          || /^https?%3a%2f%2f/i.test(t.trim())
          || /^[a-z0-9-]+(?:%2e[a-z0-9-]+)+(?::\d+)?(?:%2f|[/?#]|$)/i.test(t.trim())
          || /^https?(?:&(?:#\d+|#x[0-9a-f]+|colon);)/i.test(t.trim());
        const findUrlString = (value: unknown): string | undefined => {
          if (typeof value === 'string') return urlCandidate(value) ? value : undefined;
          if (Array.isArray(value)) {
            for (const item of value) { const found = findUrlString(item); if (found) return found; }
          } else if (value && typeof value === 'object') {
            for (const item of Object.values(value)) { const found = findUrlString(item); if (found) return found; }
          }
          return undefined;
        };
        if (/^[{[]/.test(s)) {
          try {
            const found = findUrlString(JSON.parse(s));
            if (found) { s = found.trim(); continue; }
          } catch { /* bukan JSON, lanjut pola lain */ }
        }
        const xmlTag = s.match(/^<([A-Za-z][\w:-]*)(?:\s[^>]*)?>(.+)<\/\1>$/s);
        if (xmlTag && urlCandidate(xmlTag[2])) { s = xmlTag[2].trim(); continue; }
        const vcard = s.match(/^(?:item\d+\.)?(?:url|x-socialprofile)(?:;[^:\r\n]*)?:\s*(.+)$/is);
        if (vcard && urlCandidate(vcard[1])) { s = vcard[1].trim(); continue; }
        const refDef = s.match(/^\[[^\]]+\]:\s*(.+)$/s);
        if (refDef && urlCandidate(refDef[1])) { s = refDef[1].trim(); continue; }
        const copiedLines = s.split(/\r?\n|\\[nrt]/).map((line) => line.trim()).filter(Boolean);
        if (copiedLines.length > 1) {
          const line = copiedLines.find((item) => {
            const labelled = item.replace(/^(?:[-*+]\s+)?/, '').match(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=]\s*|\s*=>\s*|[ \t]+)(\S+)$/u);
            return urlCandidate(item)
              || /^\[[^\]]+\]:\s*\S+/s.test(item)
              || /^<[A-Za-z][\w:-]*\b[^>]*\b(?:href|url|xmlurl|content|src)\s*=/i.test(item)
              || (!!labelled && urlCandidate(labelled[1].replace(/^["']|["'],?$/g, '')));
          });
          if (line) { s = line; continue; }
        }
        const queryMatch = s.match(/\?|#(?!(?:\d+|x[0-9a-f]+);)/i);
        const queryAt = queryMatch?.index ?? -1;
        const entityHead = queryAt === -1 ? s : s.slice(0, queryAt);
        const entityTail = queryAt === -1 ? '' : s.slice(queryAt);
        const entityDecoded = entityHead.replace(
          /&(?:#(\d+)|#x([0-9a-f]+)|(colon|sol|period|commat|num|equals|amp));/gi,
          (_m, dec, hex, named) => {
            if (dec || hex) {
              const code = dec ? Number(dec) : parseInt(hex, 16);
              return code >= 32 && code <= 126 ? String.fromCharCode(code) : _m;
            }
            return ({ colon: ':', sol: '/', period: '.', commat: '@', num: '#', equals: '=', amp: '&' } as Record<string, string>)[String(named).toLowerCase()] || _m;
          },
        ) + entityTail;
        if (entityDecoded !== s && urlCandidate(entityDecoded)) { s = entityDecoded.trim(); continue; }
        if (/^https?%3a%2f%2f/i.test(s)
          || /^[a-z0-9-]+(?:%2e[a-z0-9-]+)+(?::\d+)?(?:%2f|[/?#]|$)/i.test(s)) {
          try {
            const decoded = decodeURIComponent(s);
            if (urlShaped(decoded)) { s = decoded.trim(); continue; }
          } catch { /* persen rusak, biarkan ditolak di bawah */ }
        }
        if (/&amp;/i.test(s)) { s = s.replace(/&amp;/gi, '&'); continue; }
        // Baris tabel markdown salin dokumen/spreadsheet
        // ("| Instagram | url |", "| WA | wa.me/<nomor> |")
        // dulu gagal parse sehingga ikon+float hilang.
        // Hanya sel berbentuk URL yang diambil (dua sel,
        // atau sel terakhir bila kolomnya lebih), jadi teks
        // bebas ("| Catatan | halo dunia |") utuh dan isi
        // ?text= ber-pipa tidak terpotong; allowlist host +
        // aturan profil/nomor tetap menolak host penyamar.
        const tableCells = /^\|.*\|$/.test(s)
          ? s.split('|').map((cell) => cell.trim()).filter(Boolean) : [];
        if (tableCells.length >= 2) {
          const tableCell = tableCells.find((cell, idx) =>
            (tableCells.length === 2 || idx === tableCells.length - 1)
            && urlCandidate(cell.replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, '')));
          if (tableCell) { s = tableCell; continue; }
        }
        const bbcode = s.match(/^\[(url|link|img)(?:=([^\]]+))?\](.*)\[\/\1\]$/is);
        if (bbcode) { s = (bbcode[2] || bbcode[3]).trim(); continue; }
        // Sintaks tautan markup dokumen/wiki/chat (Slack
        // <url|label>, Org [[url][label]], Doku/Tiddly
        // [[url|label]] / [[label|url]], LaTeX \href{url}{label}
        // + \url{url}, AsciiDoc link:url[label] + url[label],
        // RST `label <url>`_ + .. _label: url, MediaWiki
        // [url label]) dulu gagal parse sehingga ikon+float
        // hilang. Hanya kandidat berbentuk URL yang diambil,
        // teks bebas utuh, isi ?text= berkurung siku tidak
        // dipotong; allowlist host + aturan profil/nomor tetap
        // menolak host penyamar.
        const markupLink = s.match(/^<([^<>\s|]+)\|[^<>]*>$/s)
          || s.match(/^\[\[(.+?)\]\[[^\]]*\]\]$/s)
          || s.match(/^\\href\{([^{}]+)\}\{[^{}]*\}$/s)
          || s.match(/^\\url\{([^{}]+)\}$/s)
          || s.match(/^link:([^\s\[]+)\[[^\]]*\]$/is)
          || s.match(/^`[^`<>]*<([^<>]+)>`__?$/s)
          || s.match(/^\.\.\s+_[^:\n]+:\s*(\S+)$/s)
          || s.match(/^\[(\S+)\s+[^\]]+\]$/s);
        if (markupLink && urlCandidate(markupLink[1])) { s = markupLink[1].trim(); continue; }
        const wikiPipe = s.match(/^\[\[([^\[\]|]+)\|([^\[\]|]+)\]\]$/s);
        if (wikiPipe && (urlCandidate(wikiPipe[1]) || urlCandidate(wikiPipe[2]))) {
          s = (urlCandidate(wikiPipe[1]) ? wikiPipe[1] : wikiPipe[2]).trim(); continue;
        }
        const asciidoc = s.match(/^([^\s\[]+)\[[^\]]*\]$/s);
        if (asciidoc && !/[?#]/.test(asciidoc[1]) && urlCandidate(asciidoc[1])) {
          s = asciidoc[1].trim(); continue;
        }
        // Sintaks tautan Jira/Confluence ([label|url] /
        // [url|label]), Pod Perl (L<label|url>,
        // L<<label|url>>, L<url>), RST anonymous (__ url),
        // dan shortcode WordPress
        // ([button url="url"]label[/button]) salin
        // dokumen/wiki/CMS dulu gagal parse atau terpotong
        // sehingga ikon+float hilang, termasuk bentuk yang
        // sama sesudah penanda daftar/emoji bio. Hanya sisi
        // berbentuk URL yang diambil, teks bebas utuh, isi
        // ?text= ber-pipa tidak dipotong pola pipa tunggal;
        // allowlist host + aturan profil/nomor tetap menolak
        // host penyamar.
        const markupPrefix = '(?:(?:>\\s*|[-*+\\u2022\\u00B7]\\s+|\\d{1,3}[.)]\\s+)(?:\\[[ xX]\\]\\s+)?|(?:\\p{Extended_Pictographic}[\\uFE0F\\u200D\\p{Extended_Pictographic}]*\\s*)+)?';
        const jiraPipe = s.match(new RegExp(`^${markupPrefix}\\[([^\\[\\]|]+)\\|([^\\[\\]|]+)\\]$`, 'su'));
        if (jiraPipe && (urlCandidate(jiraPipe[1]) || urlCandidate(jiraPipe[2]))) {
          s = (urlCandidate(jiraPipe[1]) ? jiraPipe[1] : jiraPipe[2]).trim(); continue;
        }
        const podLink = s.match(new RegExp(`^${markupPrefix}L<<\\s*([^<>]+?)\\s*>>$`, 'su'))
          || s.match(new RegExp(`^${markupPrefix}L<([^<>]+)>$`, 'su'));
        if (podLink) {
          const podParts = podLink[1].split('|').map((part) => part.trim());
          const podUrl = podParts.find((part) => urlCandidate(part));
          if (podUrl) { s = podUrl; continue; }
        }
        const rstAnon = s.match(new RegExp(`^${markupPrefix}__\\s+(\\S+)$`, 'su'));
        if (rstAnon && urlCandidate(rstAnon[1])) { s = rstAnon[1].trim(); continue; }
        const shortcode = s.match(new RegExp(`^${markupPrefix}\\[([A-Za-z][\\w-]*)\\b[^\\]]*?\\b(?:url|href|link)\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s\\]]+))[^\\]]*\\](?:.*\\[/\\1\\])?$`, 'isu'));
        if (shortcode && urlCandidate(shortcode[2] || shortcode[3] || shortcode[4])) {
          s = (shortcode[2] || shortcode[3] || shortcode[4]).trim(); continue;
        }
        // Tag HTML/XML ber-atribut salin head dokumen/CMS/feed
        // (<link rel="me" href="url">, <meta property="og:url"
        // content="url">, <atom:link href="url"/>, OPML
        // <outline xmlUrl="url"/>, <social url="url"/>) dan XML
        // bersarang sitemap/RSS (<url><loc>url</loc></url>,
        // <channel><link>url</link></channel>) dulu gagal parse
        // sehingga ikon+float hilang, termasuk sesudah penanda
        // daftar/emoji bio. Hanya nilai atribut/isi berbentuk
        // URL yang diambil, teks bebas tidak jadi tautan;
        // allowlist host + aturan profil/nomor tetap menolak
        // host penyamar.
        const tagAttr = s.match(new RegExp(`^${markupPrefix}<([A-Za-z][\\w:-]*)\\b[^>]*?\\b(?:href|url|xmlurl|content|src)\\s*=\\s*(?:"([^"]+)"|'([^']+)'|\\{\\s*["'\`]((?:[^"'\`]+))["'\`]\\s*\\}|([^\\s>]+))[^>]*>(?:.*</\\1>)?$`, 'isu'));
        if (tagAttr) {
          const tagValue = (tagAttr[2] || tagAttr[3] || tagAttr[4] || tagAttr[5] || '')
            .replace(/&amp;/gi, '&').trim()
            .replace(/\/$/, (slash) => (tagAttr[5] && /\/>\s*$/.test(s) ? '' : slash));
          if (urlCandidate(tagValue)) { s = tagValue; continue; }
        }
        const nestedXml = s.match(new RegExp(`^${markupPrefix}<([A-Za-z][\\w:-]*)(?:\\s[^>]*)?>\\s*<([A-Za-z][\\w:-]*)(?:\\s[^>]*)?>(.+?)</\\2>\\s*</\\1>$`, 'isu'));
        if (nestedXml && urlCandidate(nestedXml[3])) { s = nestedXml[3].trim(); continue; }
        // Deep-link aplikasi resmi salin tombol bio/link-tool
        // (instagram://user?username=<akun>,
        // whatsapp://send?phone=<nomor>&text=...,
        // tg://resolve?domain=<channel>, tg://join?invite=<kode>,
        // twitter://user?screen_name=<akun>, fb://profile/<id>)
        // dulu skemanya terpotong pola label menjadi
        // "//user?username=..." sehingga ikon+float hilang walau
        // akun/nomornya sah, termasuk sesudah penanda daftar/
        // emoji/label ("WA: whatsapp://send?..."). Kanonikkan ke
        // https profil/chat resmi yang sama; allowlist host +
        // aturan profil/nomor di bawah tetap menolak akun rute
        // sistem, nomor lokal, dan platform yang tidak cocok.
        // Bentuk deep-link tidak sah (instagram://media?id=...,
        // whatsapp://send tanpa phone) dibiarkan utuh untuk
        // ditolak di bawah, tidak dipotong jadi host palsu.
        const deepLink = s.match(new RegExp(`^${markupPrefix}(?:[\\p{L}][\\p{L}\\p{N} _./-]{0,39}?\\s*[:=|]\\s*)?(instagram|whatsapp|tg|twitter|fb):\\/\\/(.+)$`, 'isu'));
        if (deepLink) {
          const deepScheme = deepLink[1].toLowerCase();
          let deepCanonical = '';
          try {
            const deepUrl = new URL(`${deepScheme}://${deepLink[2].trim()}`);
            const deepParam = (name: string) => {
              for (const [key, value] of deepUrl.searchParams) {
                if (key.toLowerCase() === name) return value.trim();
              }
              return '';
            };
            const deepHost = deepUrl.hostname.toLowerCase();
            if (deepScheme === 'instagram' && deepHost === 'user') {
              const deepName = deepParam('username').replace(/^@/, '');
              if (/^[A-Za-z0-9._]{1,30}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
                deepCanonical = `https://instagram.com/${deepName}`;
              }
            } else if (deepScheme === 'whatsapp' && deepHost === 'send') {
              const deepPhoneRaw = deepParam('phone');
              let deepPhone = deepPhoneRaw.replace(/\D/g, '');
              if (deepPhone.startsWith('00')) deepPhone = deepPhone.slice(2);
              if (/^(?:\+|00)?[\d\s().-]+$/.test(deepPhoneRaw)
                && /^[1-9]\d{4,14}$/.test(deepPhone)) {
                const deepText = deepParam('text');
                deepCanonical = `https://wa.me/${deepPhone}${deepText ? `?text=${encodeURIComponent(deepText)}` : ''}`;
              }
            } else if (deepScheme === 'tg' && deepHost === 'resolve' && !deepParam('post')) {
              const deepName = deepParam('domain').replace(/^@/, '');
              if (/^[A-Za-z0-9_]{5,32}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
                deepCanonical = `https://t.me/${deepName}`;
              }
            } else if (deepScheme === 'tg' && deepHost === 'join') {
              const deepInvite = deepParam('invite');
              if (/^[A-Za-z0-9_-]{5,64}$/.test(deepInvite) && /[A-Za-z0-9]/.test(deepInvite)) {
                deepCanonical = `https://t.me/joinchat/${deepInvite}`;
              }
            } else if (deepScheme === 'twitter' && deepHost === 'user') {
              const deepName = deepParam('screen_name').replace(/^@/, '');
              if (/^[A-Za-z0-9_]{1,15}$/.test(deepName) && /[A-Za-z0-9]/.test(deepName)) {
                deepCanonical = `https://x.com/${deepName}`;
              }
            } else if (deepScheme === 'fb' && deepHost === 'profile') {
              const deepId = deepUrl.pathname.replace(/^\//, '').replace(/\/$/, '');
              if (/^[1-9]\d{4,19}$/.test(deepId)) {
                deepCanonical = `https://facebook.com/profile.php?id=${deepId}`;
              }
            }
          } catch { /* deep-link rusak, ditolak di bawah */ }
          if (!deepCanonical) break;
          s = deepCanonical; continue;
        }
        const emojiLabel = s.match(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+(.+)$/su);
        if (emojiLabel && urlShaped(emojiLabel[1].trim()
              .replace(/^(\*\*|__|~~|==|\|\||``|`|\*|_)[\p{L}][\p{L}\p{N} _.\/-]{0,39}?:?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)/u, '')
          .replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '')
          .replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?\s*[\[(]/u, '')
          .replace(/^(?:\[\[|<(?!a\s)|\\(?:href|url)\{|link:|`[^`<>]*<|\[(?=(?:https?:\/\/|\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|\s))))/i, '').replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) { s = emojiLabel[1].trim(); continue; }
        const label = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)(?:\s*=>\s*|\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)(.+)$/su);
        if (label && !/^(?:https?|ftp|javascript|mailto|tel)$/i.test(label[1].trim())
          && urlShaped(label[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
          s = label[2].trim(); continue;
        }
        // Label + URL berkurung/berkutip salin dokumen/bio
      // ("Instagram (https://instagram.com/<akun>)",
      // "WA [wa.me/<nomor>]", '"Instagram": <url>',
      // "'WA' - wa.me/<nomor>") dulu gagal parse sehingga
      // ikon+float hilang. Sama guard label biasa: isi
      // kurung/sisa wajib berbentuk URL, teks bebas
      // ("Catatan (halo dunia)") utuh, allowlist host +
      // aturan profil/nomor tetap menolak host penyamar.
      const bracketLabel = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)\s*[\[(](.+)[\])]$/su);
      if (bracketLabel && urlShaped(bracketLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
        s = bracketLabel[2].trim(); continue;
      }
      const quotedLabel = s.match(/^(?:["'\u201C\u2018\u00AB\u2039])([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)(?:["'\u201D\u2019\u00BB\u203A])(?:\s*=>\s*|\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)(.+)$/su);
      if (quotedLabel && urlShaped(quotedLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
        s = quotedLabel[2].trim(); continue;
      }
      // Label tebal/miring markdown salin bio
      // ("**Instagram:** url", "**WA**: wa.me/<nomor>",
        // "~~Instagram:~~ url", "`Instagram:` url",
        // "==Instagram:== url", "||Instagram:|| url"),
      // "_IG:_ url") dan label bentuk env/daftar
      // ("INSTAGRAM_URL=url", "Hubungi-Admin: wa.me/<nomor>",
      // "IG→url" tanpa spasi) dulu gagal parse sehingga
      // ikon+float hilang. Guard bentuk URL sama label biasa:
      // teks bebas tebal ("**Catatan** halo dunia") utuh,
      // allowlist host + aturan profil/nomor tetap menolak
      // host penyamar.
      const boldLabel = s.match(/^(\*\*|__|~~|==|\|\||``|`|\*|_)([\p{L}][\p{L}\p{N} _.\/-]{0,39}?):?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)(.+)$/su);
      if (boldLabel && urlShaped(boldLabel[3].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
        s = boldLabel[3].trim(); continue;
      }
      // Label hanya dipisah tab/spasi (salin TSV spreadsheet
      // "Instagram<TAB>url", bio "WA wa.me/<nomor>") dulu gagal
      // parse sehingga ikon+float hilang. Sisa wajib satu token
      // berbentuk URL; kalimat bebas ("Kunjungi kami sekarang")
      // utuh, allowlist host tetap menolak host penyamar.
      const spaceLabel = s.match(/^([\p{L}][\p{L}\p{N} _.\/-]{0,39}?)[ \t]+(\S+)$/su);
      if (spaceLabel && !/^(?:https?|ftp|javascript|mailto|tel)$/i.test(spaceLabel[1].trim())
        && urlShaped(spaceLabel[2].trim().replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
        s = spaceLabel[2].trim(); continue;
      }
      const tailLabel = s.match(/^(.+?)(?:\s+[\[(][\p{L}][\p{L}\p{N} _-]{0,39}[\])]|\s+(?:[-\u2013\u2014]|\|)\s+[\p{L}][\p{L}\p{N} _-]{0,39})$/su);
        if (tailLabel && urlShaped(tailLabel[1].trim()) && !/[\[(]/.test(tailLabel[1]) && !/[?#]/.test(tailLabel[1])) {
          s = tailLabel[1].trim(); continue;
        }
        // Penanda daftar salin chat/dokumen ("- url",
        // "• wa.me/<nomor>", "1. url") hanya dilepas
        // bila sisanya berbentuk URL/host bertitik (boleh
        // masih terbungkus penekanan/kode), jadi teks bebas
        // tidak berubah jadi tautan.
        // Blockquote ("> url") dan task-list
        // ("- [ ] url") salin dokumen bentuk yang sama;
        // guard bentuk URL di bawah tetap berlaku jadi
        // teks bebas berpenanda tidak jadi tautan.
        const list = s.match(/^(?:>\s*|(?:[-*+\u2022\u00B7]|\d{1,3}[.)])\s+)(?:\[[ xX]\]\s+)?(.+)$/s);
        if (list && /^(?:https?:\/\/|\/\/|\[[^\]]*\]\(|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$))/i
          .test(list[1].trim().replace(/^(?:>\s*|[-*+\u2022\u00B7]\s+|\d{1,3}[.)]\s+|\[[ xX]\]\s+)+/, '').replace(/^(?:\p{Extended_Pictographic}[\uFE0F\u200D\p{Extended_Pictographic}]*\s*)+/u, '').replace(/^(\*\*|__|~~|==|\|\||``|`|\*|_)[\p{L}][\p{L}\p{N} _.\/-]{0,39}?:?\1(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*|\s+)/u, '').replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '').replace(/^[\p{L}][\p{L}\p{N} _.\/-]{0,39}?\s*[\[(]/u, '').replace(/^(?:["'\u201C\u2018\u00AB\u2039])[\p{L}][\p{L}\p{N} _.\/-]{0,39}?(?:["'\u201D\u2019\u00BB\u203A])(?:\s*[:=|,;]\s*|\s+[-\u2013]\s+|\s*(?:\u2014|\u2192|\u00BB)\s*)/u, '').replace(/^(?:\[\[|<(?!a\s)|\\(?:href|url)\{|link:|`[^`<>]*<|\[(?=(?:https?:\/\/|\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|\s))))/i, '').replace(/^(?:\*\*|__|~~|==|\|\||``|`|[*_\u00AB\u2039(<"'])+/, ''))) {
          s = list[1].trim(); continue;
        }
        // Penekanan/kode markdown (**url**, __url__, *url*,
        // _url_, ~~url~~, ``url``) bentuk salin yang sama;
        // dulu gagal parse sehingga ikon+float hilang.
        const emphasis = s.match(/^(\*\*|__|~~|==|\|\||``)(.+)\1$/s)
          || s.match(/^([*_])(.+)\1$/s);
        if (emphasis) { s = emphasis[2].trim(); continue; }
        if (s.length >= 2 && pairs[s[0]] === s[s.length - 1]) {
          s = s.slice(1, -1).trim();
          continue;
        }
        if (!/[?#]/.test(s)) {
          const stripped = s.replace(/[,.;:!?\u2026\u00BB\u203A]+$/, '')
            .replace(/([)\]}]+)$/, (tail) => {
              const openers = (s.match(/[([{]/g) || []).length;
              const closers = (s.match(/[)\]}]/g) || []).length;
              return closers > openers ? tail.slice(closers - openers) : tail;
            });
          if (stripped !== s) { s = stripped.trim(); continue; }
        }
        break;
      }
      return s;
    };
    const platformKey = typeof rawPlatform === 'string'
      ? stripWaFormat(rawPlatform.normalize('NFKC')).trim().toLowerCase().replace(/[\s_-]+/g, '') : '';
    const isWhatsapp = platformKey === 'whatsapp' || platformKey === 'wa';
    // Active numerik/string longgar (1/"1"/"ya"/"aktif"/"on")
    // selaras SocialIcons; "false"/0 tetap nonaktif.
    const isActive = rawActive === true || rawActive === 1
      || (typeof rawActive === 'string'
        && ['true', '1', 'ya', 'aktif', 'on', 'yes'].includes(stripWaFormat(rawActive.normalize('NFKC')).trim().toLowerCase()));
    if (!isWhatsapp || !isActive || typeof s.url !== 'string') continue;
    // URL raksasa dari data rusak tidak dirender jadi href float,
    // selaras cap ikon footer SocialIcons v55; entri sah
    // berikutnya tetap dicoba.
    // Set format yang sama dengan cleanUrl SocialIcons: karakter
    // format di path (mis. hangul filler/variation selector
    // sebelum nomor) dulu dibuang ikon tetapi tidak float,
    // sehingga ikon tampil dan float hilang untuk URL yang sama.
    const waClean = stripWaFormat(s.url).replace(/[\uFF01-\uFF5E\u3002]/g, (ch) => ch === '\u3002' ? '.' : String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    if (waClean.trim().length > 2048) continue;
    try {
      // Alamat WhatsApp tanpa skema (wa.me/628...) atau
      // protocol-relative yang ditempel admin dulu gagal parse
      // dan float hilang walau ikon footer tampil; lengkapi
      // https untuk bentuk host bertitik, validasi host/nomor
      // di bawah tetap menolak penyamar.
      const waRaw = unwrapCopiedUrl(waClean);
      const waNormalized = waRaw.startsWith('//')
        ? `https:${waRaw}`
        : /^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?([/?#]|$)/i.test(waRaw)
          ? `https://${waRaw}`
          : waRaw;
      const waUrl = new URL(waNormalized);
      // Titik akar FQDN (wa.me.) adalah host resmi yang sama;
      // tanpa normalisasi float hilang bila admin menempel bentuk itu.
      const waHost = waUrl.hostname.replace(/\.$/, '');
      // Float berlabel "Hubungi Admin" wajib benar-benar menuju
      // nomor admin: wa.me/ tanpa nomor atau whatsapp.com polos
      // dulu tetap tampil tetapi hanya membuka halaman depan
      // WhatsApp. wa.me wajib path nomor; whatsapp.com wajib
      // parameter phone nomor (bentuk api.whatsapp.com/send).
      // Selaras SocialIcons: whatsapp.com hanya click-to-chat
      // /send (whatsapp.com/download?phone=... dulu membuka
      // halaman unduh), parameter phone wajib bentuk nomor
      // format internasional tanpa awalan 0, dan tautan bisnis
      // wa.me/message/<kode> yang sah tidak hilang dari float.
      const waPhoneRaw = normalizeWaDigits((waUrl.searchParams.get('phone') || '').trim());
      // Awalan panggilan internasional 00 (00628...) selaras ikon
      // SocialIcons v65: buang agar tidak ditolak awalan 0.
      const waPhoneDigits = waPhoneRaw.replace(/\D/g, '');
      const waPhone = waPhoneDigits.startsWith('00') ? waPhoneDigits.slice(2) : waPhoneDigits;
      // Tempelan wa.me/+628..., wa.me/00628..., digit ter-encode
      // persen selaras ikon v65: kanonikkan path digit polos agar
      // float tidak hilang walau ikon footer tampil.
      if (waUrl.hostname.replace(/\.$/, '') === 'wa.me'
        || waUrl.hostname.replace(/\.$/, '') === 'www.wa.me') {
        let waDecodedPath = waUrl.pathname;
        try { waDecodedPath = decodeURIComponent(waUrl.pathname); } catch { /* biarkan */ }
        // Nomor berformat pemisah (wa.me/62 813-…, wa.me/(+62)813.…)
        // selaras ikon SocialIcons v66: kanonikkan digit polos
        // agar float tidak hilang walau ikon tampil; katalog
        // wa.me/c/ tetap bukan float, nomor lokal 08… ditolak.
        // Pemisah en/em dash + digit non-Latin selaras ikon v67.
        // Varian hyphen Word/kontak serta garis miring/garis
        // bawah (wa.me/62/813_1234) selaras ikon v68.
        const waFormatted = waDecodedPath.match(/^\/((?:\+\(?|\(\+|\(|\+)?[0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59][0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59\s().\u2010\u2011\u2012\u2013\u2014\u2015\u2212/_-]*[0-9\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59])\/?$/);
        if (waFormatted) {
          let waDigits = normalizeWaDigits(waFormatted[1]).replace(/\D/g, '');
          if (waDigits.startsWith('00')) waDigits = waDigits.slice(2);
          if (/^[1-9]\d{4,14}$/.test(waDigits)) waUrl.pathname = `/${waDigits}`;
        }
      }
      // Awalan (+62) + pemisah en/em dash pada phone= selaras
      // ikon SocialIcons v67; varian hyphen serta garis
      // miring/garis bawah selaras ikon v68. Tanda + di tengah
      // tetap ditolak.
      const waPhoneOk = /^(?:\+\(?|\(\+|\(|\+)?[\d\s().\u2010\u2011\u2012\u2013\u2014\u2015\u2212/_-]+$/.test(waPhoneRaw)
        && waPhone.length >= 5 && waPhone.length <= 15 && !waPhone.startsWith('0');
      // www.wa.me host resmi yang sama dan ikon footer
      // SocialIcons menerimanya; float dulu hilang untuk bentuk
      // itu walau ikon tampil. Subdomain wa.me lain
      // (chat/api.wa.me/<nomor>) bukan click-to-chat resmi dan
      // dulu lolos float+ikon; samakan persis SocialIcons.
      const waIsMe = waHost === 'wa.me' || waHost === 'www.wa.me';
      // Kode bisnis/QR simbol saja ("message/-----") bukan
      // tautan sah, selaras SocialIcons.
      const waCodeOk = (re: RegExp) => re.test(waUrl.pathname)
        && /[A-Za-z0-9]/.test(waUrl.pathname.split('/').filter(Boolean).pop() || '');
      // Bentuk /send hanya sah di host click-to-chat resmi
      // (whatsapp.com, www, api): subdomain lain yang ditempel
      // admin (chat/business.whatsapp.com/send?phone=...) dulu
      // lolos float+ikon padahal bukan alamat chat, selaras
      // SocialIcons.
      const waSendHost = ['whatsapp.com', 'www.whatsapp.com', 'api.whatsapp.com'].includes(waHost);
      const waHasNumber = waIsMe
        ? /^\/[1-9]\d{4,14}\/?$/.test(waUrl.pathname)
          || waCodeOk(/^\/message\/[A-Za-z0-9_-]{5,64}\/?$/)
          // wa.me/qr/<kode> tautan QR resmi yang membuka chat
          // admin, sah untuk float. Katalog wa.me/c/<nomor>,
          // channel, dan undangan grup chat.whatsapp.com hanya
          // ikon footer: bukan chat admin, float menolaknya.
          || waCodeOk(/^\/qr\/[A-Za-z0-9_-]{5,64}\/?$/)
        : waSendHost && /^\/send\/?$/.test(waUrl.pathname) && waPhoneOk;
      // Tempelan lama http://wa.me/<nomor> dulu float hilang
      // walau ikon footer (v64) meng-upgrade host resmi persis
      // ke https; samakan di sini. Href float selalu https,
      // port 80 bawaan http dibuang, port/skema lain ditolak.
      if (['https:', 'http:'].includes(waUrl.protocol) && !waUrl.username && !waUrl.password
        && (!waUrl.port || waUrl.port === '443' || (waUrl.protocol === 'http:' && waUrl.port === '80'))
        && waHasNumber && (waIsMe || waSendHost)) {
        if (waUrl.protocol === 'http:') {
          waUrl.protocol = 'https:';
          if (waUrl.port === '80') waUrl.port = '';
        }
        // Bentuk /send: phone ditulis ulang digit kanonis.
        if (/^\/send\/?$/.test(waUrl.pathname) && waPhoneOk) {
          waUrl.searchParams.set('phone', waPhone);
        }
        whatsapp = waUrl.toString();
        break;
      }
    } catch { /* entri rusak dilewati */ }
  }
  const siteAddress = Array.from((typeof site.address === 'string' ? site.address : '')
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, ' ')
    .replace(/\s+/g, ' ').trim()).slice(0, 200).join('').trim();

  const [isAuth, setIsAuth] = useState(checkIsAuthenticated);
  const [userProfile, setUserProfile] = useState(() => (checkIsAuthenticated() ? getUserProfile() : null));
  const [showDropdown, setShowDropdown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now);
  const authRef = useRef(isAuth);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  // Link drawer/dropdown unmount saat menu ditutup untuk navigasi:
  // fokus dipindah ke main tujuan agar tidak jatuh ke body; coba lagi
  // sebentar bila rute lazy belum memasang main, tanpa mencuri fokus
  // yang sudah dipindahkan pengguna.
  const focusMainAfterNavigation = () => {
    let attempts = 0;
    const tryFocus = () => {
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      const main = document.querySelector<HTMLElement>('#main-content, #pu-main, main, [role="main"]');
      if (main) {
        if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        main.focus({ preventScroll: true });
        return;
      }
      attempts += 1;
      if (attempts < 9) window.setTimeout(tryFocus, Math.min(400, attempts * 75));
    };
    requestAnimationFrame(tryFocus);
  };


  useEffect(() => {
    const authStatus = checkIsAuthenticated();
    authRef.current = authStatus;
    setIsAuth(authStatus);
    setUserProfile(authStatus ? getUserProfile() : null);
    setMobileMenuOpen(false);
    setShowDropdown(false);
  }, [location.pathname]);

  useEffect(() => {
    const syncAuth = () => {
      setNowMs(Date.now());
      const authStatus = checkIsAuthenticated();
      const authChanged = authRef.current !== authStatus;
      authRef.current = authStatus;
      const active = document.activeElement as HTMLElement | null;
      const drawer = document.getElementById('pu-nav-drawer');
      const focusWillUnmount = !!active && ((authChanged && !!drawer?.contains(active))
        || (authStatus
          ? active.classList.contains('pu-login-link')
            || active.classList.contains('pu-trial-link')
          : !!dropdownRef.current?.contains(active)));
      setIsAuth(authStatus);
      setUserProfile(authStatus ? getUserProfile() : null);
      // Perubahan auth nyata menutup drawer+dropdown; sync fokus tanpa
      // perubahan auth tidak menutup menu yang sedang dipakai.
      if (authChanged) { setShowDropdown(false); setMobileMenuOpen(false); }
      if (focusWillUnmount) {
        requestAnimationFrame(() => {
          if (authStatus) accountButtonRef.current?.focus();
          else document.querySelector<HTMLElement>('.pu-trial-link')?.focus();
        });
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') syncAuth(); };
    window.addEventListener('storage', syncAuth);
    window.addEventListener('focus', syncAuth);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', syncAuth);
      window.removeEventListener('focus', syncAuth);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        const drawer = document.getElementById('pu-nav-drawer');
        const focusInDrawer = !!drawer && drawer.contains(document.activeElement);
        const focusOnToggle = document.activeElement === mobileToggleRef.current;
        setMobileMenuOpen(false);
        if (focusInDrawer || focusOnToggle) requestAnimationFrame(() => document.querySelector<HTMLElement>('.pu-nav-links a')?.focus());
      } else if (document.querySelector('.pu-nav-links')?.contains(document.activeElement)) {
        // Menyempit ke <1024px: link nav tengah tersembunyi, fokus
        // pindah ke hamburger, pintu masuk nav yang sama di mobile.
        requestAnimationFrame(() => mobileToggleRef.current?.focus());
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowDropdown(false);
      }
      // Ketuk konten di luar header menutup drawer mobile juga,
      // sama seperti dropdown; sebelumnya drawer tetap menutupi
      // konten sampai hamburger/link diklik.
      if (mobileMenuOpen && navRef.current && !navRef.current.contains(event.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      // Escape hasil key-repeat/komposisi IME (membatalkan
      // komposisi aksara) bukan perintah menutup menu: dulu
      // drawer/dropdown ikut tertutup dan fokus dicuri ke
      // tombol header. Escape biasa tetap menutup.
      // Escape ber-modifier adalah shortcut browser/OS
      // (Ctrl+Escape, Alt+Escape): dulu ikut menutup menu dan
      // mencuri fokus padahal pengguna tidak memerintahkan itu.
      if (event.key !== 'Escape' || event.repeat || event.isComposing
        || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey
        || !(showDropdown || mobileMenuOpen)) return;
      // Hanya tangani bila fokus memang di menu/tombol pembukanya.
      // Escape dari input/konten utama (mis. menutup saran browser)
      // tidak boleh menutup menu diam-diam apalagi mencuri fokus
      // ke tombol header.
      const active = document.activeElement;
      const drawer = document.getElementById('pu-nav-drawer');
      const focusInDropdown = !!dropdownRef.current && !!active && dropdownRef.current.contains(active);
      const focusInDrawer = !!drawer && !!active && drawer.contains(active);
      const focusInNav = !!navRef.current && !!active && navRef.current.contains(active);
      if (!focusInDropdown && !focusInDrawer && !focusInNav) return;
      // Kembalikan fokus ke tombol pembuka agar pengguna keyboard
      // tidak kehilangan posisi sesudah menu ditutup.
      if (showDropdown && focusInDropdown) accountButtonRef.current?.focus();
      else if (mobileMenuOpen) mobileToggleRef.current?.focus();
      else if (showDropdown) accountButtonRef.current?.focus();
      setShowDropdown(false);
      setMobileMenuOpen(false);
    };
    document.addEventListener('pointerdown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => { document.removeEventListener('pointerdown', handleClickOutside); document.removeEventListener('keydown', handleEscape); };
  }, [showDropdown, mobileMenuOpen]);

  const handleLogout = () => {
    clearUserAuthSession();
    authRef.current = false;
    setIsAuth(false);
    setUserProfile(null);
    setShowDropdown(false);
    setMobileMenuOpen(false);
    navigate('/login');
    focusMainAfterNavigation();
  };

  // Chip akun tidak boleh kosong/rusak: email hanya tampil utuh bila
  // bentuknya sah (satu @, lokal tanpa spasi, domain berlabel + TLD).
  // Email rusak (budi@, @@, spasi di tengah, karakter tak terlihat)
  // jatuh ke nama profil bersih, lalu lokal bersih, lalu "Pengguna".
  const cleanText = (v: unknown) => (typeof v === 'string' ? v : '')
    .normalize('NFKC')
    .replace(/&(?:amp|lt|gt|quot|#0?39|apos|nbsp|#0?64|#x40|commat);/gi, (m) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#039;': "'", '&apos;': "'", '&nbsp;': ' ', '&#64;': '@', '&#064;': '@', '&#x40;': '@', '&commat;': '@' } as Record<string, string>)[m.toLowerCase()] || ' ')
    .replace(/[\u0000-\u001F\u007F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, '')
    .replace(/\s+/g, ' ').trim();
  const rawEmail = cleanText(userProfile?.email);
  const emailHasSpace = /\s/.test(rawEmail);
  const emailParts = rawEmail.split('@');
  const rawLocal = emailParts[0] || '';
  const emailLocal = rawLocal
    .replace(/[^\p{L}\p{N}._+\- ]/gu, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/\.{2,}/g, '.').replace(/^[._+\-]+|[._+\-]+$/g, '');
  const emailDomain = (emailParts[1] || '').toLowerCase();
  const emailValid = !emailHasSpace && emailParts.length === 2 && !!emailLocal
    && rawEmail.length <= 254 && rawLocal.length <= 64
    && /^[\p{L}\p{N}]/u.test(rawLocal) && /[\p{L}\p{N}]$/u.test(rawLocal) && !rawLocal.includes('..')
    && /^[\p{L}\p{N}!#$%&'*+\-/=?^_`{|}~.]+$/u.test(rawLocal)
    && /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(emailDomain);
  const accountEmail = emailValid ? `${rawLocal}@${emailDomain}` : '';
  // Nama profil juga tidak boleh junk: email/URL lain, placeholder
  // null/undefined, atau simbol/emoji saja jatuh ke lokal/Pengguna.
  // Potong per code point agar pasangan surrogate tidak terbelah.
  // Tag HTML sederhana dibuang (<b>Budi</b> -> Budi); tag berbahaya
  // atau sisa junk sesudahnya tetap ditolak di bawah.
  const rawName = cleanText(userProfile?.name);
  const rawNameOriginal = typeof userProfile?.name === 'string' ? userProfile.name : '';
  const profileName = Array.from(
    /<\s*\/?\s*(?:script|style|iframe|object|embed|form|input|button|a|img|svg|math)\b/i.test(rawName)
      ? ''
      : rawName.replace(/<\/?[a-z][a-z0-9-]*\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim(),
  ).slice(0, 60).join('').trim();
  const placeholderWords = new Set(['null', 'undefined', 'nan', 'n/a', 'na', 'none', 'nil', 'kosong', 'empty', 'anonymous', 'anonim', 'unknown', 'user', 'pengguna', 'guest', 'tamu', 'tbd', 'tba', 'test', 'testing', 'dummy', 'default', 'member', 'pelanggan', 'customer', 'localhost']);
  // Placeholder ber-separator/angka (null-null, unknown_user, user01)
  // sama junk-nya dengan bentuk polos; token dipecah separator dan
  // ekor digit dibuang sebelum dicocokkan.
  const placeholderKey = (w: string) => w.toLowerCase()
    .replace(/^[^\p{L}\p{N}/]+|[^\p{L}\p{N}/]+$/gu, '').replace(/\d+$/u, '');
  const nameTokens = profileName.toLowerCase().split(/[\s\-_]+/u)
    .map(placeholderKey).filter(Boolean);
  const namePhrase = profileName.toLowerCase().replace(/[\-_]+/gu, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '').replace(/\s+/g, ' ');
  const nameIsPlaceholder = nameTokens.length > 0
    && (nameTokens.every((w) => placeholderWords.has(w))
      || /^(?:tanpa nama|no name|tidak diketahui|belum diisi|not set|belum ada nama|tidak ada nama|nama kosong|belum ada|tidak ada)$/i.test(namePhrase));
  // Pemisah titik aksara lain sama dengan titik biasa khusus
  // deteksi junk; tampilan nama sah tidak diubah. Enumerasi v12
  // (gmail。com, gmail・com katakana, gmail፡com Ethiopic,
  // gmail՝com Armenia, gmail᠃com Mongolian, gmail។com Khmer,
  // gmail။com Myanmar, gmail᛫com runic) ternyata hanya sebagian:
  // probe 353 pemisah titik/tanda kalimat aksara lain (Syriac
  // U+0701, Samaritan, danda Devanagari U+0964, shad Tibet
  // U+0F0D, Ethiopic U+1360, Canadian U+166E, Philippine,
  // Limbu, Buginese, Tai Tham, Balinese, Lepcha, Ol Chiki,
  // Lisu, Vai, Bamum, Phags-pa, Saurashtra, Kayah, Javanese,
  // Cham, Tai Viet, Meetei, Aegean, Ugaritic/Phoenician divider,
  // Kharoshthi, Brahmi/Chakma/Sharada/Khojki/Newa/Siddham/Modi/
  // Takri/Ahom/Dives Akuru/Zanabazar/Soyombo danda, Bassa Vah,
  // Pahaw Hmong, Medefaidrin, Duployan, Sutton, dot operator
  // U+22C5, raised dot U+2E33, triangular/white bullet, koma/
  // titik koma/simbol rapat gmail,com gmail;com gmail€com
  // gmail★com) 349 masih lolos di v12. Sekarang prinsip kategori
  // Unicode: semua tanda baca Po/Ps/Pe/Pi/Pf/Pc + simbol S +
  // format tak terlihat Cf (invisible operator U+2061, shorthand/
  // musical/Egyptian format) + dot-above Lm (U+02D9 terurai NFKC
  // jadi spasi+mark, ditangani pola mark di bawah; Lisu
  // U+A4F8/A4F9) jadi titik, dan %2e jadi titik. Dikecualikan
  // apostrof (O'Brien, D'Angelo, Hawai'i aman; gmail'com tetap
  // ditolak pola pemisah+TLD di bawah), slash/backslash
  // (Budi/Ani, Budi\Ani aman karena Ani bukan TLD), underscore
  // (Budi_Santoso aman; gmail_com ditolak pola pemisah+TLD),
  // dan titik dua (12:30, fe80::1, mailto: tetap pola aslinya;
  // gmail:com ditolak pola pemisah+TLD). Nama ber-pemisah
  // ber-spasi (Budi • Santoso, Siti ・ Aminah, Siti ፡ Aminah,
  // Budi & Ani, Budi ❤️ Ani, Jakarta, Indonesia) aman karena
  // pola domain wajib rapat dan TLD ber-spasi wajib daftar TLD.
  // Trade-off sadar: simbol rapat antar kata (Budi★Santoso,
  // Budi,Santoso tanpa spasi, Budi[Ani]) terbaca domain-like
  // dan "Budi & Co" terbaca label + titik + TLD co.
  // v15: kategori C sisa (private-use Co logo Apple U+F8FF,
  // unassigned Cn, control Cc U+0085, surrogate Cs) juga pemisah
  // titik khusus deteksi junk: gmail<U+E000>com, gmail<U+0378>com,
  // gmail<U+0085>com dulu lolos tampil. Nama sah ber-Co di tepi
  // (Budi<U+E000>) aman karena sesudah titik tidak ada label.
  const junkName = profileName
    .replace(/%2e/gi, '.')
    .replace(/[\p{Cf}\p{Co}\p{Cn}\p{Cc}\p{Cs}]/gu, '.')
    .replace(/[\uA4F8\uA4F9]/g, '.')
    .replace(/(?![\u0027\u2018\u2019\u02BB\u02BC\u05F3\u2032\u2035\/\\_:\u2215\u2044\u2571\u2572\u29F5\u29F6\u29F7\u29F8])[\p{Po}\p{Ps}\p{Pe}\p{Pi}\p{Pf}\p{Pc}\p{S}]/gu, '.')
    .replace(/[\u2215\u2044\u2571\u2572\u29F5\u29F6\u29F7\u29F8\\]/g, '/')
    .replace(/\.{2,}/g, '.');
  const tldList = '(?:com|net|org|id|co|io|me|ly|gg|xyz|site|online|info|biz|app|dev|link|click|top|vip|museum|travel|test|local|internal|example|invalid|academy|technology|digital|global|world|life|live|today|company|business|finance|money|cloud|store|shop|blog|news|media|group|team|pro|guru|expert|solutions|services|consulting|agency|studio|design|art|photography|education|school|university|health|care|legal|law|tax|insurance|bank|market|trade|hosting|domain|website|web|page|space|fun|club|zone|network|systems|software|tech|ai|tv|fm|am|cc|ws|mobi|name|tel|asia|eu|uk|us|de|jp|cn|in|sg|my|au|nl|fr|es|it|br|kr|tw|hk|th|vn|ph|email|chat|video|coffee|hotel|games|game|play|win|cash|gold|pizza|cafe|bar|music|movie|film|love|family|kids|gift|gifts|flowers|florist|garden|dog|cat|pet|pets|church|fashion|beauty|fitness|yoga|dance|photo|photos|pics|stream|tube|bet|casino|loan|credit|cards|tours|holiday|holidays|flights|homes|house|land|auto|cars|car|bike|bikes|golf|soccer|football|basketball|tennis|hockey|events|tickets|wedding|dating|singles|party|show|actor|theater|theatre|audio|band|rocks|beer|wine|food|kitchen|recipes|restaurant|pub|voyage|cruises|vacations|rentals|estate|properties|property|apartments|mortgage|builders|construction|contractors|plumbing|cleaning|repair|tools|equipment|supply|parts|motorcycles|boats|yachts|fishing|vet|faith|bible|christmas|jewelry|diamonds|watch|shoes|clothing|boutique|salon|spa|clinic|dental|doctor|hospital|pharmacy|vision|surgery|rehab|therapy|attorney|lawyer|accountant|taxi|cab|limo|transport|logistics|shipping|cargo|freight|moving|storage|security|camera|computer|computers|engineering|energy|solar|green|eco|organic|healthcare|medical|ventures|capital|investments|fund|funds|financial|accounting|audit|management|marketing|advertising|publishing|press|report|reviews|support|help|guide|wiki|directory|listings|jobs|careers|work|hire|training|courses|college|institute|library|gallery|graphics|city|express|delivery|deals|sale|shopping|markets|auction|cheap|free|codes|coupons|men|women|baby|toys|farm|fish|horse|accountants|adult|aero|airforce|analytics|archi|army|associates|author|bargains|baseball|best|bingo|bio|black|blue|broker|buzz|cam|ceo|charity|chef|coach|community|cooking|cool|cricket|dad|data|date|day|dentist|director|earth|engineer|enterprise|exchange|fail|fans|feedback|forex|forum|foundation|frl|fyi|gives|giving|hair|holdings|hotels|industries|international|lol|makeup|model|models|mom|nails|navy|new|ngo|ninja|now|one|ong|partners|pink|plumber|plus|poker|porn|producer|red|rent|research|rugby|run|science|sex|sexy|silver|ski|skin|social|style|sucks|surf|town|trading|villas|vodka|webcam|white|wtf|xxx|forsale|lotto|africa|alsace|amsterdam|arab|barcelona|bayern|berlin|boston|brussels|budapest|bzh|capetown|cologne|corsica|cymru|durban|eus|gal|gent|hamburg|helsinki|irish|joburg|koeln|krd|kyoto|lat|london|madrid|melbourne|miami|moscow|nagoya|nrw|nyc|okinawa|paris|quebec|rio|ruhr|saarland|scot|stockholm|swiss|sydney|taipei|tatar|tirol|tokyo|vegas|vlaanderen|wales|wien|yokohama|zuerich|ru|ua|pl|cz|sk|hu|ro|bg|gr|tr|il|ae|sa|qa|kw|eg|za|ng|ke|gh|ma|dz|tn|ar|cl|pe|ve|mx|ca|nz|ie|pt|ch|se|dk|fi|ee|lv|lt|hr|rs|si|ba|mk|al|md|kz|uz|az|ge|pk|bd|lk|np|mm|kh|la|bn|fj|pg|sb|vu|ki|sh|ac|im|je|gi|mt|cy|lu|li|mc|ad|sm|va|fo|gl|ax|aq|gs|fk|su|abogado|autos|bid|camp|casa|catering|center|cfd|claims|condos|contact|country|creditcard|degree|democrat|direct|discount|domains|exposed|furniture|futbol|gay|glass|gmbh|gratis|gripe|guitars|haus|host|how|immobilien|inc|ink|insure|kaufen|kim|lease|lgbt|lighting|limited|living|llc|loans|ltd|luxury|maison|mba|meme|memorial|menu|moda|monster|mov|onl|ooo|phd|physio|pictures|place|productions|promo|qpon|racing|radio|realty|reisen|republican|rip|sarl|schule|sbs|soy|supplies|tattoo|tienda|tips|tires|uno|vin|vote|voting|works|zip|abudhabi|google|apple|amazon|microsoft|youtube|netflix|samsung|bmw|audi|ford|toyota|honda|nissan|sony|nokia|oracle|cisco|dell|ibm|visa|alibaba|baidu|yahoo|bing|chrome|android|gmail|hotmail|skype|xbox|windows|azure|aws|target|walmart|nike|lego|hbo|fox|abc|bloomberg|mit|edu|gov|mil|able|ads|arpa|arte|athleta|book|booking|bot|box|build|buy|cal|call|career|case|catholic|channel|circle|compare|coop|cpa|creditunion|cruise|cyou|deal|dealer|desi|diet|diy|docs|dot|download|drive|dubai|eat|enterprises|fan|fast|ferrari|fiat|fidelity|final|fire|fit|fly|foo|gap|gbiz|gdn|gle|globo|gmo|gmx|godaddy|goo|goog|gop|got|grocery|gucci|hangout|here|hermes|hiphop|hiv|hot|hoteles|hsbc|hyundai|ice|icu|imdb|immo|infiniti|ing|int|intuit|ist|istanbul|itau|itv|jaguar|java|jeep|jot|joy|juegos|juniper|kia|kinder|kindle|kiwi|kosher|kred|latino|lexus|lidl|lifeinsurance|lifestyle|like|lilly|lincoln|llp|locker|locus|lotte|luxe|man|mango|map|marriott|maserati|mattel|med|meet|mini|mint|mitsubishi|mobile|moe|moi|monash|mormon|moto|mutual|nab|nationwide|natura|nba|nec|netbank|neustar|next|nexus|nfl|nhk|nico|nikon|nissay|norton|nowruz|nowtv|obi|observer|off|office|omega|open|orange|origins|osaka|ott|ovh|panasonic|pars|pay|phone|pictet|pid|pin|ping|pioneer|pnc|pohl|politie|post|prime|prod|prof|progressive|protection|prudential|quest|read|realestate|realtor|redumbrella|reise|reit|reliance|ren|rest|review|rich|rodeo|rogers|room|rsvp|rwe|safe|safety|sakura|samsclub|sanofi|sap|sas|save|saxo|sbi|scb|scholarships|search|seat|secure|seek|select|seven|sew|sfr|sharp|shell|shia|shiksha|silk|sina|sky|sling|smart|smile|sncf|softbank|sohu|song|sport|spot|srl|stada|staples|star|statebank|statefarm|study|suzuki|swatch|tab|talk|taobao|telefonica|temasek|teva|thd|tiaa|tiffany|tmall|toray|toshiba|travelers|tui|tunes|tvs|ubank|ubs|uconnect|uol|ups|vana|vanguard|verisign|vig|viking|virgin|viva|vivo|volvo|vuelos|walter|wang|watches|weather|weatherchannel|weber|wed|weibo|weir|whoswho|williamhill|winners|wme|woodside|wow|wtc|xerox|xfinity|xin|yamaxun|yandex|you|yun|zappos|zara|zero)';
  // v27: union chip v25 + tagline final v26, plus gTLD
  // brand/generik nyata sisa di luar daftar v25 (google/
  // apple/amazon/microsoft/youtube/netflix/samsung/bmw/
  // audi/ford/toyota/visa/gmail/chrome/android/windows/
  // azure/aws/target/walmart/nike/lego/edu/gov/mil/able/
  // ads/book/booking/bot/box/build/buy/call/career/case/
  // channel/circle/compare/coop/cruise/deal/desi/diet/
  // docs/dot/download/drive/dubai/eat/fan/fast/ferrari/
  // final/fire/fit/fly/foo/gap/grocery/hangout/here/
  // hermes/hiphop/hiv/hot/ice/icu/imdb/immo/ing/int/
  // intuit/ist/jaguar/java/jeep/jot/joy/kia/kinder/
  // kindle/kiwi/kosher/kred/latino/lexus/like/lincoln/
  // llp/locker/lotte/luxe/man/mango/map/marriott/med/
  // meet/mini/mint/mobile/moe/moi/mormon/moto/mutual/
  // nab/nationwide/natura/nba/nec/netbank/neustar/next/
  // nexus/nfl/nhk/nico/nikon/nokia/norton/nowruz/nowtv/
  // obi/observer/off/office/omega/open/orange/origins/
  // osaka/ott/ovh/panasonic/pars/pay/phone/pin/ping/
  // pioneer/pnc/pohl/politie/post/prime/prod/prof/
  // progressive/protection/prudential/quest/read/
  // realestate/realtor/redumbrella/reise/reit/reliance/
  // ren/rest/review/rich/rodeo/rogers/room/rsvp/rwe/
  // safe/safety/sakura/samsclub/sanofi/sap/sas/save/
  // saxo/sbi/scb/scholarships/search/seat/secure/seek/
  // select/seven/sew/sfr/sharp/shell/shia/shiksha/silk/
  // sina/sky/skype/sling/smart/smile/sncf/softbank/
  // sohu/song/sport/spot/srl/stada/staples/star/
  // statebank/statefarm/study/suzuki/swatch/tab/talk/
  // taobao/telefonica/temasek/teva/thd/tiaa/tiffany/
  // tmall/toray/toshiba/travelers/tui/tunes/tvs/ubank/
  // ubs/uconnect/uol/ups/vana/vanguard/verisign/vig/
  // viking/virgin/viva/vivo/volvo/vuelos/walter/wang/
  // watches/weather/weatherchannel/weber/wed/weibo/
  // weir/whoswho/williamhill/winners/wme/woodside/wow/
  // wtc/xerox/xfinity/xin/yamaxun/yandex/you/yun/
  // zappos/zara/zero/dll, terverifikasi daftar IANA)
  // ditambah ke tldList + tldWide sekaligus. Nama sah
  // polos (Budi Google, Siti Apple, Agus Ford, Rina
  // Wang, Budi Chase-like) aman karena wajib token
  // digit/provider/kata angka/NoNl/slash-digit/pemisah
  // sebelum TLD; cc kata Inggris at/be/is/no/by/as/do/
  // so/to dan ambigu pro/art/ai/tv/me/in/my/it/us/am/es
  // tetap di luar demi nama sah.
  // v25: 84 gTLD generik sisa v24 (zip/mov/host/camp/
  // center/contact/country/discount/promo/gratis/lgbt/
  // llc/inc/ltd/gmbh/mba/phd/radio/tattoo/tips/vote/
  // works/abudhabi/dll) ikut union ini.
  // v25: gTLD generik nyata sisa di luar daftar v24
  // (zip/mov/host/camp/center/contact/country/discount/
  // promo/gratis/lgbt/llc/inc/ltd/gmbh/mba/phd/radio/
  // tattoo/tips/vote/works/abudhabi/dll) ditambah ke
  // tldList + tldWide sekaligus agar bentuk pemisah/
  // slash/mark/digit-rapat/kata-dot/dot-spasi dan digit/
  // provider/kata angka/NoNl/slash-digit tertutup. Nama
  // generik ber-TLD kata (Budi Camp, Rina Kim, Siti Host)
  // aman karena wajib token digit/provider/kata angka/
  // NoNl/slash-digit/pemisah sebelum TLD; brand gTLD dan
  // cc kata Inggris at/be/is/no/by/as/do/so/to tetap di
  // luar demi nama sah.
  // v24: gTLD kata Inggris + ccTLD di luar daftar v23
  // (engineer/dentist/plumber/sucks/wtf/ninja/best/cool/
  // mom/dad/blue/day/now/chef/data/social/army/london/
  // paris/tokyo/dll + cc ru/ua/pl/cz/mx/ca/nz/ch/se/su/dll)
  // ditambah ke tldList + tldWide sekaligus agar bentuk
  // pemisah/slash/mark/digit-rapat/kata-dot/dot-spasi dan
  // digit/provider/kata angka/NoNl/slash-digit tertutup.
  // cc kata Inggris at/be/is/no/by/as/do/so/to sengaja tetap
  // di luar (Budi At, Bo Be, Agus No aman), sama ambigu
  // pro/art/ai/tv/me/in/my/it/us/am/es. Nama generik
  // ber-TLD kata (Budi Engineer, Siti Blue, Agus Ru) aman
  // karena wajib token digit/provider/kata angka/NoNl/
  // slash-digit/pemisah sebelum TLD.
  // v23: TLD nyata di luar subset pola digit/provider v21
  // (life/live/today/group/team/care/fun/name sudah di tldList
  // tapi belum di subset v21; gTLD email/chat/video/coffee/
  // hotel/games/dll belum di tldList sama sekali; ccTLD uk/de/
  // jp/eu/sg/au/nl/fr/br/kr/tw/hk/th/vn/ph/cn/cc/ws/fm/ly/gg).
  // TLD ambigu pro/art/ai/tv/me/in/my/it/us/am/es sengaja tetap
  // di luar pola digit/provider (1A Pro, Bo Ai, Agus Me, Budi
  // My, Siti It aman); nama generik ber-TLD kata (Budi Coffee,
  // Bo Team, Agus Care) aman karena wajib token digit/provider/
  // kata angka/NoNl/slash-digit sebelum TLD.
  const tldWide = '(?:life|live|today|group|team|care|fun|name|email|chat|video|coffee|hotel|games|game|play|win|cash|gold|pizza|cafe|bar|music|movie|film|love|family|kids|gift|gifts|flowers|florist|garden|dog|cat|pet|pets|church|fashion|beauty|fitness|yoga|dance|photo|photos|pics|stream|tube|bet|casino|loan|credit|cards|tours|holiday|holidays|flights|homes|house|land|auto|cars|car|bike|bikes|golf|soccer|football|basketball|tennis|hockey|events|tickets|wedding|dating|singles|party|show|actor|theater|theatre|audio|band|rocks|beer|wine|food|kitchen|recipes|restaurant|pub|voyage|cruises|vacations|rentals|estate|properties|property|apartments|mortgage|builders|construction|contractors|plumbing|cleaning|repair|tools|equipment|supply|parts|motorcycles|boats|yachts|fishing|vet|faith|bible|christmas|jewelry|diamonds|watch|shoes|clothing|boutique|salon|spa|clinic|dental|doctor|hospital|pharmacy|vision|surgery|rehab|therapy|attorney|lawyer|accountant|taxi|cab|limo|transport|logistics|shipping|cargo|freight|moving|storage|security|camera|computer|computers|engineering|energy|solar|green|eco|organic|healthcare|medical|ventures|capital|investments|fund|funds|financial|accounting|audit|management|marketing|advertising|publishing|press|report|reviews|support|help|guide|wiki|directory|listings|jobs|careers|work|hire|training|courses|college|institute|library|gallery|graphics|city|express|delivery|deals|sale|shopping|markets|auction|cheap|free|codes|coupons|men|women|baby|toys|farm|fish|horse|uk|de|jp|eu|sg|au|nl|fr|br|kr|tw|hk|th|vn|ph|cn|cc|ws|fm|ly|gg|accountants|adult|aero|airforce|analytics|archi|army|associates|author|bargains|baseball|best|bingo|bio|black|blue|broker|buzz|cam|ceo|charity|chef|coach|community|cooking|cool|cricket|dad|data|date|day|dentist|director|earth|engineer|enterprise|exchange|fail|fans|feedback|forex|forum|foundation|frl|fyi|gives|giving|hair|holdings|hotels|industries|international|lol|makeup|model|models|mom|nails|navy|new|ngo|ninja|now|one|ong|partners|pink|plumber|plus|poker|porn|producer|red|rent|research|rugby|run|science|sex|sexy|silver|ski|skin|social|style|sucks|surf|town|trading|villas|vodka|webcam|white|wtf|xxx|forsale|lotto|africa|alsace|amsterdam|arab|barcelona|bayern|berlin|boston|brussels|budapest|bzh|capetown|cologne|corsica|cymru|durban|eus|gal|gent|hamburg|helsinki|irish|joburg|koeln|krd|kyoto|lat|london|madrid|melbourne|miami|moscow|nagoya|nrw|nyc|okinawa|paris|quebec|rio|ruhr|saarland|scot|stockholm|swiss|sydney|taipei|tatar|tirol|tokyo|vegas|vlaanderen|wales|wien|yokohama|zuerich|ru|ua|pl|cz|sk|hu|ro|bg|gr|tr|il|ae|sa|qa|kw|eg|za|ng|ke|gh|ma|dz|tn|ar|cl|pe|ve|mx|ca|nz|ie|pt|ch|se|dk|fi|ee|lv|lt|hr|rs|si|ba|mk|al|md|kz|uz|az|ge|pk|bd|lk|np|mm|kh|la|bn|fj|pg|sb|vu|ki|sh|ac|im|je|gi|mt|cy|lu|li|mc|ad|sm|va|fo|gl|ax|aq|gs|fk|su|abogado|autos|bid|camp|casa|catering|center|cfd|claims|condos|contact|country|creditcard|degree|democrat|direct|discount|domains|exposed|furniture|futbol|gay|glass|gmbh|gratis|gripe|guitars|haus|host|how|immobilien|inc|ink|insure|kaufen|kim|lease|lgbt|lighting|limited|living|llc|loans|ltd|luxury|maison|mba|meme|memorial|menu|moda|monster|mov|onl|ooo|phd|physio|pictures|place|productions|promo|qpon|racing|radio|realty|reisen|republican|rip|sarl|schule|sbs|soy|supplies|tattoo|tienda|tips|tires|uno|vin|vote|voting|works|zip|abudhabi|google|apple|amazon|microsoft|youtube|netflix|samsung|bmw|audi|ford|toyota|honda|nissan|sony|nokia|oracle|cisco|dell|ibm|visa|alibaba|baidu|yahoo|bing|chrome|android|gmail|hotmail|skype|xbox|windows|azure|aws|target|walmart|nike|lego|hbo|fox|abc|bloomberg|mit|edu|gov|mil|able|ads|arpa|arte|athleta|book|booking|bot|box|build|buy|cal|call|career|case|catholic|channel|circle|compare|coop|cpa|creditunion|cruise|cyou|deal|dealer|desi|diet|diy|docs|dot|download|drive|dubai|eat|enterprises|fan|fast|ferrari|fiat|fidelity|final|fire|fit|fly|foo|gap|gbiz|gdn|gle|globo|gmo|gmx|godaddy|goo|goog|gop|got|grocery|gucci|hangout|here|hermes|hiphop|hiv|hot|hoteles|hsbc|hyundai|ice|icu|imdb|immo|infiniti|ing|int|intuit|ist|istanbul|itau|itv|jaguar|java|jeep|jot|joy|juegos|juniper|kia|kinder|kindle|kiwi|kosher|kred|latino|lexus|lidl|lifeinsurance|lifestyle|like|lilly|lincoln|llp|locker|locus|lotte|luxe|man|mango|map|marriott|maserati|mattel|med|meet|mini|mint|mitsubishi|mobile|moe|moi|monash|mormon|moto|mutual|nab|nationwide|natura|nba|nec|netbank|neustar|next|nexus|nfl|nhk|nico|nikon|nissay|norton|nowruz|nowtv|obi|observer|off|office|omega|open|orange|origins|osaka|ott|ovh|panasonic|pars|pay|phone|pictet|pid|pin|ping|pioneer|pnc|pohl|politie|post|prime|prod|prof|progressive|protection|prudential|quest|read|realestate|realtor|redumbrella|reise|reit|reliance|ren|rest|review|rich|rodeo|rogers|room|rsvp|rwe|safe|safety|sakura|samsclub|sanofi|sap|sas|save|saxo|sbi|scb|scholarships|search|seat|secure|seek|select|seven|sew|sfr|sharp|shell|shia|shiksha|silk|sina|sky|sling|smart|smile|sncf|softbank|sohu|song|sport|spot|srl|stada|staples|star|statebank|statefarm|study|suzuki|swatch|tab|talk|taobao|telefonica|temasek|teva|thd|tiaa|tiffany|tmall|toray|toshiba|travelers|tui|tunes|tvs|ubank|ubs|uconnect|uol|ups|vana|vanguard|verisign|vig|viking|virgin|viva|vivo|volvo|vuelos|walter|wang|watches|weather|weatherchannel|weber|wed|weibo|weir|whoswho|williamhill|winners|wme|woodside|wow|wtc|xerox|xfinity|xin|yamaxun|yandex|you|yun|zappos|zara|zero)';
  const nameIsJunk = !profileName
    || profileName.toLowerCase() === rawEmail.toLowerCase()
    || profileName.includes('@')
    // Pola skema/encoding/at-dot diuji di nama asli: normalisasi
    // junkName mengubah : % [ ] jadi titik sehingga pola ini
    // putus (https%3A%2F%2Fjahat tanpa titik, budi%40gmail).
    || /(?:https?:\/\/|www\s*\.)/i.test(profileName)
    || /https?%3a%2f%2f/i.test(profileName)
    // Skema apa pun (ftp://, mailto:, tel:, sms:, file:, data:)
    // bukan nama orang.
    || /\b[a-z][a-z0-9+.-]*:\/\//i.test(profileName)
    || /\b(?:mailto|tel|sms|geo|file|data|javascript|vbscript):/i.test(profileName)
    || /[\[({]\s*(?:at|dot)\s*[\])}]|\s+at\s+\S+\s+dot\s+|%40/i.test(profileName)
    // "gmail dot com" / "gmail titik com" (juga punto/punkt/point/
    // punt/ponto) tanpa at juga domain.
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\s+(?:dot|d0t|titik|t1tik|punto|punkt|point|punt|ponto)\\s+${tldList}\\b`, 'iu').test(junkName)
    // TLD dieja ber-spasi (gmail . c o m) juga domain; gelar
    // ber-spasi (Budi. S E) aman karena bukan ejaan TLD umum.
    || /\b[\p{L}\p{N}-]+\s*\.\s*(?:c\s+(?:o|0)\s+m|n\s+(?:e|3)\s+t|(?:o|0)\s+r\s+g|(?:i|1)\s+d)\b/iu.test(junkName)
    // Domain telanjang bentuk apa pun: subdomain/multi-label
    // (sub.gmail.com, mail.gmail.co.id), TLD di luar daftar umum
    // (museum/travel/test/local), port/query/titik ekor, underscore,
    // domain IDN/Unicode (münchen.de, домен.рф, 例え.jp), terbungkus
    // tanda baca ((gmail.com), gmail.com!, cek:gmail.com, .gmail.com).
    // Nama sah ber-spasi sesudah titik (St. John, A. Rahman,
    // Prof. Dr. Budi, Budi S.E., M.M.) aman karena pola ini wajib
    // label.label rapat tanpa spasi dan TLD minimal 2 huruf.
    || /(?:^|[^\p{L}\p{N}])(?:[\p{L}\p{N}_-]+\.)+[\p{L}]{2,}(?:[/?#:.]\S*)?(?![\p{L}\p{N}])/iu.test(junkName)
    || /[\p{L}\p{N}]\.\.[\p{L}\p{N}]/u.test(junkName)
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\s+\\.\\s*${tldList}\\b`, 'iu').test(junkName)
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\s*\\.\\s+${tldList}\\b`, 'iu').test(junkName)
    // TLD berdigit/leet/angka/emoji lolos pola domain huruf:
    // gmail.com1, gmail.c0m, gmail.123, 🔑.com, gmail.🔑 bukan
    // nama. Bab 3.14/Versi 2.0 aman (label angka, TLD angka wajib
    // label huruf >=3); 👋 Budi aman (emoji tanpa titik+TLD).
    // Pola emoji diuji di nama asli karena emoji ternormalisasi
    // jadi titik di junkName.
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\.\\s*${tldList}[\\p{N}-]`, 'iu').test(junkName)
    || /\b[\p{L}\p{N}-]+\.(?:c0m|n3t|0rg|1d|c0|10|g00gle)\b/iu.test(junkName)
    || /(?:^|[^\p{L}\p{N}])[\p{L}]{3,}\.\p{N}{2,}(?![\p{L}\p{N}])/iu.test(junkName)
    || new RegExp(`\\p{Emoji_Presentation}+\\.${tldList}\\b`, 'iu').test(profileName)
    || /\b[\p{L}]{3,}\.\p{Emoji_Presentation}/iu.test(profileName)
    // Bentuk garis miring (gmail/com) dan host lokal ber-port/path.
    || new RegExp(`\\b[\\p{L}\\p{N}-]+/\\p{N}*(?:${tldList}|c0m|n3t|0rg|1d)\\b`, 'iu').test(junkName)
    // Pemisah yang dikecualikan normalisasi (dash semua aksara
    // Pd termasuk two/three-em dash, underscore, apostrof,
    // titik dua) tetap domain bila langsung sebelum TLD:
    // gmail-com, gmail—com, gmail_com, gmail'com, gmail:com
    // ditolak; Mary-Jane, Budi_Santoso, Budi—Santoso, O'Brien,
    // Hawai'i, 12:30 aman karena sesudah pemisah bukan TLD.
    || new RegExp(`[\\p{L}\\p{N}]+\\s*(?:[\\p{Pd}_'\\u2018\\u2019\\u02BB\\u02BC\\u05F3\\u2032\\u2035:]\\s*)+(?:\\p{N}+\\s*)?(?:${tldList}|c0m|n3t|0rg|1d)\\b`, 'iu').test(junkName)
    // Mark aksara lain sebelum TLD: dot-above terurai NFKC
    // (gmail ˙com), combining dot (gmail\u0307com), danda mark
    // Zanabazar/Bassa Vah/Duployan/Wancho (kategori M) ditolak;
    // aksen nama sah (Renée terurai) aman karena mark-nya
    // sebelum huruf nama, bukan sebelum TLD.
    || new RegExp(`[\\p{L}\\p{N}]\\s*\\p{M}+\\s*(?:\\p{N}+\\s*)?(?:${tldList}|c0m|n3t|0rg|1d)\\b`, 'iu').test(junkName)
    // v15: pemisah kategori lain langsung sebelum TLD.
    // Digit aksara lain Nd (gmail١com Arab, gmail१com Devanagari)
    // dan digit hasil NFKC (gmail²com -> gmail2com, gmail①com)
    // adalah pemisah label-TLD; nama sah ber-angka ber-spasi
    // (A١ Budi, Kelas Ⅲ Budi, Budi ①) aman karena wajib rapat
    // token berhuruf + digit + TLD/leet (v16: label campur
    // digit gm4il١com dan label pendek ab١com/al2id ikut).
    || new RegExp(`\\b[\\p{L}\\p{N}]*\\p{L}[\\p{L}\\p{N}]*\\p{N}+(?:${tldList}|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || /\b\p{N}+(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip)\b/iu.test(junkName)
    // Modifier letter Lm (gmailːcom U+02D0, gmailˑcom, gmailˈcom,
    // gmailʹcom) pemisah sebelum TLD; Hawaiʻi/Budiʹ Santoso aman
    // karena sesudah Lm bukan TLD rapat.
    || new RegExp(`[\\p{L}\\p{N}]+\\s*(?:\\p{Lm}\\s*)+(?:\\p{N}+\\s*)?(?:${tldList}|c0m|n3t|0rg|1d)\\b`, 'iu').test(junkName)
    // v17: label digit campur sisa v16 ditutup: label pendek/
    // campur digit ber-spasi + TLD panjang (ab 1 com,
    // gmail 1 museum), digit beruntun ber-spasi, TLD/leet
    // berdigit ekor (gmail1com2, gmail.c0m1, gmail.1c0m),
    // kata dot bahasa lain rapat + leet kata dot (d0t/t1tik),
    // provider kata angka lengkap, No/Nl + berlingkar label
    // campur/pendek, pemisah/slash/Lm + digit + leet, label
    // angka murni + TLD inti (123com). Nama sah Al 1 Budi,
    // Kelas 1 Kom, Siti 3D, Gmail Tiga, Bab 12.3 aman.
    // v16: digit pemisah ber-spasi (gmail ١ com, gmail١ com,
    // gmail ١com) dan digit sesudah titik (gmail.١com,
    // gmail . ١com) domain; TLD ber-spasi dibatasi daftar inti
    // agar kata sah (Budi 1 me, Agus 2 in) aman. Digit di dalam
    // TLD (gmail.c١m) juga domain; Bab 3.14/Versi 2.0 aman
    // karena sesudah digit tidak ada huruf TLD.
    || new RegExp(`\\b[\\p{L}\\p{N}-]*\\p{L}[\\p{L}\\p{N}-]*\\s*\\p{N}+(?:\\s+\\p{N}+)*\\s+(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software)\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b[\\p{L}\\p{N}-]*\\p{L}[\\p{L}\\p{N}-]*\\s+\\p{N}+(?:\\s+\\p{N}+)?(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software)\\p{N}*\\b`, 'iu').test(junkName)
    || /\b[\p{L}\p{N}-]+\s*\.\s*\p{N}+\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|c0m|n3t|0rg|1d|c[-_./](?:o|0)[-_./]m|n[-_./](?:e|3)[-_./]t|(?:o|0)[-_./]r[-_./]g|(?:i|1)[-_./]d|c\s+(?:o|0)\s+m|n\s+(?:e|3)\s+t|(?:o|0)\s+r\s+g|(?:i|1)\s+d)\b/iu.test(junkName)
    || /\b[\p{L}\p{N}-]*\p{L}[\p{L}\p{N}-]*\.(?:[a-z]\p{N}+[a-z]{1,3}|[a-z]{2}\p{N}+[a-z]|(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{2,})\b/iu.test(junkName)
    // Digit pemisah + TLD dieja (gmail١c-o-m, gmail١c o m) dan
    // kata dot rapat (gmail1dotcom, gmail١dotcom) domain;
    // Dotcom/Aditya aman karena wajib label + dot/titik + TLD.
    || /\b[\p{L}\p{N}-]*\p{L}[\p{L}\p{N}-]*\p{N}+\s*(?:c[-_./](?:o|0)[-_./]m|n[-_./](?:e|3)[-_./]t|(?:o|0)[-_./]r[-_./]g|(?:i|1)[-_./]d|c\s+(?:o|0)\s+m|n\s+(?:e|3)\s+t|(?:o|0)\s+r\s+g|(?:i|1)\s+d)\b/iu.test(junkName)
    || /\b[\p{L}\p{N}-]+(?:dot|d0t|titik|t1tik|punto|punkt|point|punt|ponto)(?:com|net|org|id|co|io|xyz|info|biz|app|dev|c0m|n3t|0rg|1d)\b/iu.test(junkName)
    || /\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:nol|satu|dua\s+belas|tiga\s+belas|empat\s+belas|lima\s+belas|enam\s+belas|tujuh\s+belas|delapan\s+belas|sembilan\s+belas|dua\s+puluh|sebelas|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?:com|net|org|id|museum|academy|technology)\b/iu.test(junkName)
    // Angka pecahan/romawi No/Nl (gmail½com, gmail⅓com,
    // gmailⅧcom) dan huruf berlingkar/superscript ejaan TLD
    // (gmailⓒⓞⓜ, gmailᶜᵒᵐ) terurai NFKC jadi huruf biasa
    // sehingga diuji di nama asli pra-NFKC; Kelas Ⅷ Budi dan
    // Budi½ aman karena wajib rapat label + TLD.
    || /\b[a-z0-9]*[a-z][a-z0-9]*[\p{No}\p{Nl}]+(?:com|net|org|id|co|io|xyz|info|biz|app|dev|museum|academy|technology|c0m|n3t|0rg|1d)\b/iu.test(rawNameOriginal)
    || /\b[a-z0-9]*[a-z][a-z0-9]*(?:[\u24B6-\u24E9\u{1F130}-\u{1F189}]|\p{Lm}){2,}(?![\p{L}\p{N}])/iu.test(rawNameOriginal)
    // TLD dieja ber-separator rapat (gmail.c-o-m, gmail.c_o_m,
    // gmail.c.o.m, gmail.n-e-t, gmail.i-d) domain; inisial
    // ber-spasi (Prof. Dr. I. D. Budi, Budi S.E.) aman.
    // v19: label pendek digit sisa v17 ditutup: label diawali
    // digit / digit di tengah token ber-spasi+rapat (1ab com,
    // 9x com, ab9x com, gmail9xcom, www1gmail com), label angka
    // murni + TLD panjang/ber-spasi (123museum, 1 com, 12 id,
    // 123 456 com), TLD berdigit ekor ber-spasi (gmail 1 com2,
    // gmail1 academy2), provider + TLD panjang berdigit
    // (gmail museum1), provider kata angka >10 (gmail sebelas/
    // dua belas/eleven/twelve com), No/Nl + berlingkar ber-spasi
    // (ab \u00BD com, gmail \u00BD museum, ab \u24D2\u24DE\u24DC),
    // slash ber-spasi digit (ab / 1 / com). Nama sah Al 1 Budi,
    // Kelas 1 Kom, Siti 3D, 1A Budi, Gmail Tiga, Bab 12.3 aman
    // karena wajib TLD inti/panjang sesudah token digit.
    || new RegExp(`\\b[\\p{L}\\p{N}-]*\\p{N}[\\p{L}][\\p{L}\\p{N}-]*\\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b\\p{N}+(?:\\s+\\p{N}+)*\\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software)\\p{N}*\\b`, 'iu').test(junkName)
    || /\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:com|net|org|id|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software)\p{N}*\b/iu.test(junkName)
    || /\b[a-z0-9]*[a-z][a-z0-9]*\s+[\p{No}\p{Nl}]+\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|museum|academy|technology|c0m|n3t|0rg|1d)\b/iu.test(rawNameOriginal)
    || /\b[a-z0-9]*[a-z][a-z0-9]*\s+(?:[\u24B6-\u24E9\u{1F130}-\u{1F189}]|\p{Lm}){2,}(?![\p{L}\p{N}])/iu.test(rawNameOriginal)
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\s*/\\s*(?:\\p{N}+\\s*(?:/\\s*|\\s+))?(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    // v21: sisa label diawali digit v19 ditutup. TLD di luar
    // subset v19 (1ab travel, 123shop, 123 travel, gmail blog)
    // ikut ditolak untuk token diawali digit/angka murni/
    // provider; TLD 2 huruf ambigu + pro/art/ai/tv/me/in sengaja
    // tidak (1A Pro, Bo Ai, Agus Me aman). Digit aksara lain di
    // awal (١ab com, १२ com, ١٢٣museum) dulu lolos karena \b
    // ASCII tidak mengenal digit non-ASCII, jadi awalan pola
    // (?:^|[^\p{L}\p{N}]). Label digit ber-hyphen (1-ab com),
    // angka+label+TLD ber-spasi (1 ab com, 12 ab museum),
    // angka murni + leet ber-spasi (12 c0m, 123 1d), TLD dieja
    // tanpa titik (1ab c o m, ab c-o-m; i d hanya label digit/
    // provider agar inisial I D aman), pemisah+TLD berekor digit
    // (ab_com2, gmail-com2), kata angka provider >20 (gmail dua
    // puluh satu/tiga puluh/seratus/twenty one/hundred com),
    // label kata angka (ab sebelas com, satu com), provider +
    // second-level ID ber-spasi (gmail co/or/ac/sch/go id), dan
    // romawi No/Nl di awal (Ⅷab com, Ⅷ com; diuji nama asli).
    // Nama sah 1A Budi, Siti 3D, Kelas 1 Kom, Bab 12.3, Satu
    // Budi, Kelas Sebelas, Budi Co Id, 1-Ab Budi aman.
    || new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:[\\p{L}\\p{N}-]*\\p{N}[\\p{L}][\\p{L}\\p{N}-]*|\\p{N}+(?:\\s+\\p{N}+)*)\\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|travel|click|world|shop|blog|news|media|design|school|health|legal|bank|market|tech|asia|guru|trade|club|zone|space|page|web|law|tax|tel|mobi|local|internal|example|invalid|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`(?:^|[^\\p{L}\\p{N}])\\p{N}+-[\\p{L}][\\p{L}\\p{N}-]*\\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|travel|click|world|shop|blog|news|media|design|school|health|legal|bank|market|tech|asia|guru|trade|club|zone|space|page|web|law|tax|tel|mobi|local|internal|example|invalid|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b\\p{N}+\\s+[\\p{L}][\\p{L}\\p{N}-]*\\s+(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|travel|click|world|shop|blog|news|media|design|school|health|legal|bank|market|tech|asia|guru|trade|club|zone|space|page|web|law|tax|tel|mobi|local|internal|example|invalid|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || /(?:^|[^\p{L}\p{N}])\p{N}+\s*(?:c0m|n3t|0rg|1d)\p{N}*\b/iu.test(junkName)
    || /\b[\p{L}\p{N}-]+\s+(?:c[\s-](?:o|0)[\s-]m|n[\s-](?:e|3)[\s-]t|(?:o|0)[\s-]r[\s-]g)\b/iu.test(junkName)
    || /\b(?:[\p{L}\p{N}-]*\p{N}[\p{L}\p{N}-]*|gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:i|1)[\s-]d\b/iu.test(junkName)
    || new RegExp(`[\\p{L}\\p{N}]+\\s*(?:[\\p{Pd}_'\\u2018\\u2019\\u02BB\\u02BC\\u05F3\\u2032\\u2035:]\\s*)+(?:\\p{N}+\\s*)?(?:${tldList}|c0m|n3t|0rg|1d)\\p{N}+\\b`, 'iu').test(junkName)
    || new RegExp(`\\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\\s+(?:com|net|org|id|co|io|xyz|info|biz|app|dev|site|online|link|top|vip|museum|academy|technology|digital|global|company|business|finance|money|cloud|store|agency|studio|expert|solutions|services|consulting|photography|education|university|insurance|hosting|domain|website|network|systems|software|travel|click|world|shop|blog|news|media|design|school|health|legal|bank|market|tech|asia|guru|trade|club|zone|space|page|web|law|tax|tel|mobi|local|internal|example|invalid|c0m|n3t|0rg|1d)\\p{N}*\\b`, 'iu').test(junkName)
    || /\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:co|or|ac|sch|go|mil|web|my|biz|net|desa|ponpes)\s+id\b/iu.test(junkName)
    || /\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+puluh(?:\s+(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\s+(?:ratus|ribu|juta)|seratus|seribu|sejuta|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\s](?:one|two|three|four|five|six|seven|eight|nine))?|(?:one|two|three|four|five|six|seven|eight|nine)\s+(?:hundred|thousand|million)|hundred|thousand|million)\s+(?:com|net|org|id|museum|academy|technology)\b/iu.test(junkName)
    || /(?:^|\s)(?:[\p{L}\p{N}-]+\s+)?(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:com|net|org|id|museum|academy|technology)\b/iu.test(junkName)
    || /(?:^|\s)[\p{No}\p{Nl}]+[a-z0-9]*\s*(?:com|net|org|id|co|io|xyz|info|biz|app|dev|museum|academy|technology|travel|shop|blog|c0m|n3t|0rg|1d)\b/iu.test(rawNameOriginal)
    // v23: TLD di luar subset v21 (lihat tldWide) ditutup untuk
    // token diawali digit/angka murni (1ab life, 123group,
    // 1ab email, 123coffee, 1ab uk), label digit ber-hyphen
    // (1-ab life), angka+label (1 ab coffee), provider (gmail
    // team, gmail email, gmail uk), provider kata angka (gmail
    // satu life, gmail dua puluh satu email), label kata angka
    // (satu life, ab dua belas email), romawi/NoNl awal dan
    // label+NoNl (Ⅷab life, ab½email, ab ½ life), slash digit
    // (ab / 1 / life). tldList diperluas gTLD nyata sehingga
    // pemisah/slash/mark/digit-rapat/kata-dot ikut tertutup
    // (gmail-email, ab_email, gmail/coffee, gmail dot coffee,
    // ab1email, gmailːemail). Nama sah Budi Coffee, Bo Team,
    // Agus Care, Siti Uk, Bo De, 1A Pro, Bo Ai, Agus Me, Budi
    // My, Siti It aman; Kelas 1 Life/Tim 1 Group ikut junk
    // konsisten kelas 1 travel v21 (trade-off pola digit).
    || new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:[\\p{L}\\p{N}-]*\\p{N}[\\p{L}][\\p{L}\\p{N}-]*|\\p{N}+(?:\\s+\\p{N}+)*)\\s*${tldWide}\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`(?:^|[^\\p{L}\\p{N}])\\p{N}+-[\\p{L}][\\p{L}\\p{N}-]*\\s*${tldWide}\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b\\p{N}+\\s+[\\p{L}][\\p{L}\\p{N}-]*\\s+${tldWide}\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\\s+${tldWide}\\p{N}*\\b`, 'iu').test(junkName)
    || new RegExp(`\\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\\s+(?:nol|satu|dua\\s+belas|tiga\\s+belas|empat\\s+belas|lima\\s+belas|enam\\s+belas|tujuh\\s+belas|delapan\\s+belas|sembilan\\s+belas|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+puluh(?:\\s+(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+(?:ratus|ribu|juta)|seratus|seribu|sejuta|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|(?:one|two|three|four|five|six|seven|eight|nine)\\s+(?:hundred|thousand|million)|hundred|thousand|million)\\s+${tldWide}\\b`, 'iu').test(junkName)
    || new RegExp(`(?:^|\\s)(?:[\\p{L}\\p{N}-]+\\s+)?(?:nol|satu|dua\\s+belas|tiga\\s+belas|empat\\s+belas|lima\\s+belas|enam\\s+belas|tujuh\\s+belas|delapan\\s+belas|sembilan\\s+belas|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+puluh(?:\\s+(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+(?:ratus|ribu|juta)|seratus|seribu|sejuta|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\\s](?:one|two|three|four|five|six|seven|eight|nine))?|(?:one|two|three|four|five|six|seven|eight|nine)\\s+(?:hundred|thousand|million)|hundred|thousand|million)\\s+${tldWide}\\b`, 'iu').test(junkName)
    || new RegExp(`(?:^|\\s)[\\p{No}\\p{Nl}]+[a-z0-9]*\\s*${tldWide}\\b`, 'iu').test(rawNameOriginal)
    || new RegExp(`\\b[a-z0-9]*[a-z][a-z0-9]*[\\p{No}\\p{Nl}]+${tldWide}\\b`, 'iu').test(rawNameOriginal)
    || new RegExp(`\\b[a-z0-9]*[a-z][a-z0-9]*\\s+[\\p{No}\\p{Nl}]+\\s*${tldWide}\\b`, 'iu').test(rawNameOriginal)
    || new RegExp(`\\b[\\p{L}\\p{N}-]+\\s*/\\s*\\p{N}+\\s*(?:/\\s*|\\s+)${tldWide}\\p{N}*\\b`, 'iu').test(junkName)
    || /\b[\p{L}\p{N}-]+\.(?:c[-_.](?:o|0)[-_.]m|n[-_.](?:e|3)[-_.]t|(?:o|0)[-_.]r[-_.]g|(?:i|1)[-_.]d)\b/iu.test(junkName)
    // Kata dot + TLD leet (gmail dot c0m, gmail titik n3t) dan
    // skema/provider ber-spasi (www gmail com, http gmail com,
    // gmail com) domain; nama sah Siti Ai/Budi Me aman karena
    // pola ber-spasi hanya provider/skema dikenal + com/net/org/id.
    || /\b[\p{L}\p{N}-]+\s+(?:dot|d0t|titik|t1tik|punto|punkt|point|punt|ponto)\s+(?:c0m|n3t|0rg|1d)\b/iu.test(junkName)
    || /\b(?:www|https?|ftp)\s+[\p{L}\p{N}-]+\s+(?:com|net|org|id)\b/iu.test(junkName)
    || /\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|yandex|aol|msn)\s+(?:com|net|org|id|co\.id)\b/iu.test(junkName)
    || /(?:^|[^\p{L}\p{N}])localhost(?:[.:/?#]\S*|\s*$)/i.test(profileName)
    // IPv6 ([::1], ::1, fe80::1) bukan nama; jam 12:30 satu titik
    // dua tetap aman. Diuji di nama asli karena kurung siku
    // ternormalisasi jadi titik di junkName.
    || /(?:^|\s)\[?[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,}\]?(?:\s|$)/i.test(profileName)
    || nameIsPlaceholder
    || /^\+?[\d\s().-]{7,}$/.test(profileName)
    || !/[\p{L}\p{N}]/u.test(profileName);
  const usableName = nameIsJunk ? '' : profileName;
  const accountLabel = accountEmail || usableName || emailLocal || t('nav.user');
  const shortToken = (usableName.split(' ')
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .find((w) => /[\p{L}\p{N}]/u.test(w) && !placeholderWords.has(placeholderKey(w)))) || '';
  // Lokal email placeholder (null@..., user123@...) tetap identitas
  // di label, tapi chip pendek jangan menampilkan placeholder.
  const localIsPlaceholder = placeholderWords.has(placeholderKey(emailLocal));
  const accountShort = ((emailValid && !localIsPlaceholder) ? emailLocal : shortToken || (localIsPlaceholder ? '' : emailLocal.split(' ')[0])) || t('nav.user');
  const rawSub = userProfile?.subscription;
  // expiresAt null/false/0/true bukan kedaluwarsa palsu; epoch string/
  // detik dibaca benar (detik <1e11, milidetik selebihnya); nilai di
  // luar rentang Date dianggap tidak terbukti.
  const rawExpiresAt: unknown = rawSub?.expiresAt;
  // Epoch sebagai string ("1798765432000") dulu terparse tanggal
  // tidak sah sehingga chip jatuh ke akun gratis, dan epoch detik
  // (1798765432) terbaca milidetik Januari 1970 sehingga langsung
  // "Kedaluwarsa". Angka/string angka di bawah 1e11 adalah detik
  // (milidetik masa kini ~1,7e12), selebihnya milidetik; nilai di
  // luar rentang Date sah dianggap tidak terbukti.
  // Salin-tempel/API fullwidth + zero-width ("２０２７-…",
  // "free＿trial", "ａｃｔｉｖｅ") dulu membuat tanggal tidak
  // terparse (chip akun gratis) dan status/planId tidak dikenali
  // (chip Kedaluwarsa/PRO padahal trial aktif), selaras
  // normalisasi sosmed/auth. Tanggal kalender mustahil
  // (2026-02-31, 2026-04-31) dulu di-rollover Date jadi awal
  // Maret/Mei sehingga masa aktif korup tampil lebih lama;
  // komponen wajib cocok, offset zona wajib sah (maks +14:00).
  const stripSubFormat = (v: string) => v.normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, '');
  const rawExpiresText = typeof rawExpiresAt === 'string' ? stripSubFormat(rawExpiresAt).trim() : '';
  const numericExpiresAt = typeof rawExpiresAt === 'number'
    ? rawExpiresAt
    : /^\d+(?:\.\d+)?$/.test(rawExpiresText) ? Number(rawExpiresText) : NaN;
  const isoExpires = rawExpiresText.match(/^(\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?\s*([Zz]|[+-]\d{2}:?\d{2})?)?$/);
  const isoExpiresOk = !!isoExpires && (() => {
    const [, y, mo, d, hh = '0', mm = '0', ss = '0', zone] = isoExpires;
    const probe = new Date(Date.UTC(+y, +mo - 1, +d));
    if (probe.getUTCFullYear() !== +y || probe.getUTCMonth() !== +mo - 1 || probe.getUTCDate() !== +d) return false;
    if (+mm > 59 || +ss > 60 || +hh > 24 || (+hh === 24 && (+mm !== 0 || +ss !== 0))) return false;
    if (zone && zone.toUpperCase() !== 'Z') {
      const zm = zone.match(/^[+-](\d{2}):?(\d{2})$/);
      if (!zm || +zm[2] > 59 || +zm[1] * 60 + +zm[2] > 14 * 60) return false;
    }
    return true;
  })();
  const parsedExpiresAt = Number.isFinite(numericExpiresAt) && numericExpiresAt > 0
    ? (numericExpiresAt < 1e11 ? numericExpiresAt * 1000 : numericExpiresAt)
    : isoExpiresOk ? new Date(rawExpiresText).getTime() : NaN;
  const subExpiresAt = parsedExpiresAt <= 8.64e15 ? parsedExpiresAt : NaN;
  const subscription = rawSub && Number.isFinite(subExpiresAt) ? rawSub : null;
  // Status/planId payload parsial: kapital/spasi ("Active",
  // " FREE_TRIAL ") dulu dianggap kedaluwarsa/bukan trial, dan
  // status hilang (undefined) juga langsung "Kedaluwarsa" walau
  // tanggal masih jauh. Normalisasi trim/lowercase; status
  // kosong tidak mengalahkan tanggal kedaluwarsa yang sah,
  // status eksplisit non-active tetap kedaluwarsa.
  const subStatus = typeof rawSub?.status === 'string'
    ? stripSubFormat(rawSub.status).trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  // Pemisah planId ("free-trial", "free trial") bentuk yang sama
  // dengan id kanonis free_trial; id custom lain tidak diubah
  // artinya karena hanya dibandingkan dengan free_trial.
  const subPlanId = typeof rawSub?.planId === 'string'
    ? stripSubFormat(rawSub.planId).trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const subExpired = !!subscription && (nowMs > subExpiresAt
    || (subStatus !== '' && !['active', 'aktif', 'trialing'].includes(subStatus)));
  // Chip langganan harus berubah saat masa aktif habis di tab yang
  // sama: sebelumnya Date.now() hanya dibaca saat render lain
  // kebetulan terjadi, jadi tab landing yang dibiarkan terbuka
  // tetap menampilkan Trial/PRO sesudah kedaluwarsa. Jadwalkan
  // bangun tepat pada perubahan teks berikutnya (kedaluwarsa,
  // atau hitungan hari PRO berkurang), bukan render ulang seluruh
  // layout tiap menit; kembali ke tab juga menyegarkan nowMs
  // lewat syncAuth, dan delay dijepit batas setTimeout browser.
  useEffect(() => {
    if (!subscription || subExpired) return;
    const remainingMs = subExpiresAt - nowMs;
    const dayMs = 1000 * 60 * 60 * 24;
    const remainingDays = Math.ceil(remainingMs / dayMs);
    const nextDayChangeMs = subPlanId !== 'free_trial' && remainingDays > 1
      ? remainingMs - (remainingDays - 1) * dayMs
      : remainingMs;
    const delay = Math.min(2_147_000_000, Math.max(250, Math.min(remainingMs, nextDayChangeMs) + 250));
    const timer = window.setTimeout(() => setNowMs(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [subscription, subExpired, subExpiresAt, subPlanId, nowMs]);

  // appName spasi/kosong dari admin tidak boleh membuat brand kosong.
  // appName admin tidak boleh membuat brand kosong/rusak: bukan
  // string dulu crash .trim, spasi/simbol saja junk, newline/bidi
  // mengacaukan satu baris header/footer. Normalisasi: hanya
  // string, NFKC, buang kontrol/format/bidi/tag, rapatkan
  // whitespace, wajib huruf/angka, potong 80 code point.
  const cleanedBrand = Array.from(
    (typeof settings.appName === 'string' ? settings.appName : '')
      .normalize('NFKC')
      .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  ).slice(0, 80).join('')
    .replace(/^[\p{M}\u200D]+/u, '')
    .replace(/[\p{M}\u200D]+$/u, '')
    .trim();
  const brandName = /[\p{L}\p{N}]/u.test(cleanedBrand) ? cleanedBrand : 'Portal Uang';
  const navLinks = [
    { to: '/features', label: t('nav.features') },
    { to: '/pricing', label: t('nav.pricing') },
    { to: '/blog', label: t('nav.blog') },
    { to: '/about', label: t('nav.about') },
    { to: '/visi-misi', label: t('nav.vision') },
    { to: '/faq', label: t('nav.faq') },
  ];
  // Rute React Router tidak peka huruf besar dan menerima garis
  // miring akhir (/Blog/, /PRICING): pathname mentah sebelumnya
  // membuat menu halaman yang sedang dibuka tidak ter-highlight
  // dan aria-current hilang. Normalisasi sekali untuk penanda aktif.
  // Pathname ter-encode (/%62log) dan garis miring ganda
  // (//blog) menuju halaman yang sama tetapi dulu menu tidak
  // ter-highlight; decode aman (encoding rusak dibiarkan),
  // rapikan slash beruntun sebelum dibandingkan.
  const currentPath = (() => {
    let p = location.pathname;
    try { p = decodeURIComponent(p); } catch { /* biarkan apa adanya */ }
    return p.toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  })();
  const isNavActive = (to: string) => currentPath === to || currentPath.startsWith(`${to}/`);
  // aria-current="page" hanya untuk halaman itu sendiri; link induk
  // di subhalaman (Blog saat artikel, Legal saat /legal/privacy/…)
  // sebelumnya ikut mengaku halaman saat ini ke screen reader.
  // Induk aktif memakai aria-current="true", gaya visual tetap sama.
  const ariaCurrent = (to: string) => (currentPath === to ? 'page' as const : isNavActive(to) ? true : undefined);
  // Email kontak salin-tempel fullwidth/zero-width
  // ("admin＠portaluang．id") dulu hilang dari footer;
  // normalisasi NFKC + buang format, validasi ketat tetap.
  const contactEmail = typeof site.contactEmail === 'string'
    ? site.contactEmail.normalize('NFKC').replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, '').trim() : '';
  const rawVersion = (typeof settings.appVersion === 'string' || (typeof settings.appVersion === 'number' && Number.isFinite(settings.appVersion)))
    ? String(settings.appVersion) : '';
  const versionChars = Array.from(rawVersion.normalize('NFKC').replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\u{E0001}|[\u{E0020}-\u{E007F}]/gu, '').trim().replace(/^v/i, ''));
  // Versi >32 karakter dulu dipotong diam-diam lalu tampil
  // sebagai versi lain yang salah di footer; lebih jujur
  // disembunyikan daripada menampilkan nomor versi terpotong.
  const cleanedVersion = versionChars.length <= 32 ? versionChars.join('').trim() : '';
  // Versi simbol saja ("!!!", "---") atau ber-spasi dari admin/API
  // rusak sebelumnya tampil "v!!!" di footer; hanya bentuk versi
  // wajar yang tampil. Segmen titik/dash/plus juga tidak boleh
  // kosong: "1..2", "1.", "1-", "1+" dulu lolos pola longgar v47.
  const appVersion = /^\d[\p{L}\p{N}]*(?:\.[\p{L}\p{N}]+)*(?:[-+][\p{L}\p{N}]+(?:[.-][\p{L}\p{N}]+)*)?$/u.test(cleanedVersion) ? cleanedVersion : '';
  // Email kontak footer: pola longgar lama menerima .admin@,
  // admin.@, admin@-domain-.com, dan karakter parameter mailto
  // (&subject=) sehingga tautan mailto rusak/menyesatkan.
  // Samakan ketegasan email akun: lokal tanpa titik tepi/dobel,
  // domain berlabel sah + TLD huruf/punycode IDN (xn--...).
  // Lokal Unicode/plus di href mailto di-encodeURIComponent agar
  // klien email tidak membuka alamat rusak; tampilan tetap asli.
  const contactParts = contactEmail.split('@');
  const contactLocal = contactParts[0] || '';
  const contactDomain = (contactParts[1] || '').toLowerCase();
  const contactEmailValid = contactEmail.length <= 254
    && contactParts.length === 2
    && contactLocal.length >= 1 && contactLocal.length <= 64
    && /^[\p{L}\p{N}](?:[\p{L}\p{N}._+\-]*[\p{L}\p{N}])?$/u.test(contactLocal)
    && !contactLocal.includes('..')
    && /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,}|xn--[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?)$/.test(contactDomain);
  // Tab keluar dari dropdown/drawer lanjut ke elemen fokus pertama
  // konten utama yang benar-benar terlihat: querySelector polos
  // bisa memilih elemen responsif yang sedang display:none
  // (focus() diam-diam gagal, fokus jatuh ke body), dan halaman
  // tanpa elemen fokus sama sekali juga menjatuhkan fokus.
  // Saring yang terlihat; bila tidak ada, fokus ke main itu sendiri.
  const focusFirstInMain = () => {
    const candidates = document.querySelectorAll<HTMLElement>('#main-content a[href], #main-content button:not([disabled]), #main-content input:not([disabled]), #main-content select:not([disabled]), #main-content textarea:not([disabled]), #main-content [tabindex]:not([tabindex="-1"])');
    const visible = Array.from(candidates).find((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
    (visible || document.getElementById('main-content'))?.focus();
  };
  // Aktivasi link header/footer menutup drawer + dropdown akun:
  // efek ganti rute hanya jalan bila pathname berubah, jadi klik
  // brand/nav/footer menuju halaman yang sedang dibuka (terutama
  // Enter keyboard, tanpa pointerdown di luar menu) dulu
  // membiarkan drawer/dropdown sticky tetap terbuka menutupi
  // konten. Link eksternal/mailto footer ikut menutup, sama
  // seperti pointerdown di luar header untuk mouse/sentuh.
  const closeMenusOnLink = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ((e.target as Element).closest('a[href]')) {
      setShowDropdown(false);
      setMobileMenuOpen(false);
    }
  };
  const closeMenuAndFocusMain = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    setShowDropdown(false);
    setMobileMenuOpen(false);
    focusMainAfterNavigation();
  };

  return (
    <div
      data-user-theme="clean"
      data-theme-dark="false"
      data-accent="blue"
      className="min-h-screen landing-shell user-theme-scope bg-[#F4F7FC] text-slate-900 font-sans selection:bg-[#2563EB] selection:text-white flex flex-col antialiased transition-colors duration-200"
    >
      <a href="#main-content" onClick={(e) => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); setShowDropdown(false); setMobileMenuOpen(false); const m = document.getElementById('main-content'); m?.focus({ preventScroll: true }); m?.scrollIntoView(); }} className="sr-only print:hidden focus:not-sr-only focus:absolute focus:left-[max(0.75rem,env(safe-area-inset-left))] focus:top-[max(0.75rem,env(safe-area-inset-top))] focus:z-[60] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-xl focus:bg-[#2563EB] focus:px-4 focus:font-semibold focus:text-white focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:ring-offset-2">
        {lang === 'en' ? 'Skip to main content' : 'Lewati ke konten utama'}
      </a>
      {/* Unified Top Navigation (Strict 3 Zones) */}
      <nav ref={navRef} onClickCapture={closeMenusOnLink} aria-label={lang === 'en' ? 'Primary' : 'Utama'} className="pu-topnav pu-topbar print:hidden border-b border-slate-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-50">
        <div className="pu-topbar-inner max-w-7xl mx-auto px-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:px-6 lg:px-8">
          <div className="pu-topbar-row flex flex-nowrap justify-between h-16 items-center gap-1.5 sm:gap-3 min-w-0">
            {/* Brand Zone: logo + nama + jargon, ketuk ke halaman utama */}
            <div className="pu-brand-wrap min-w-0 shrink [&_a]:rounded-xl [&_a]:focus-visible:outline-none [&_a]:focus-visible:ring-2 [&_a]:focus-visible:ring-[#2563EB] [&_a]:focus-visible:ring-offset-2 [&_.font-display]:hidden min-[400px]:[&_.font-display]:block"><BrandLogo to="/" appName={brandName} hideTagline /></div>

            {/* Center Navigation Links (5 links) */}
            <div className="pu-nav-links hidden lg:flex lg:order-2 items-center gap-6 xl:gap-7 min-w-0">
              {navLinks.map((item) => {
                const active = isNavActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`inline-flex min-h-[44px] items-center rounded-lg px-1 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 ${
                      active ? 'text-[#2563EB]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>

            {/* Right Action Zone */}
            <div className="pu-nav-actions order-3 lg:order-3 flex items-center justify-end gap-1.5 sm:gap-2.5 min-w-0 shrink ml-auto">
              {/* Ubah bahasa selalu tampil di header, login maupun tidak, mobile dan desktop */}
              <LanguageToggle className="pu-lang-compact" />
              {isAuth ? (
                <div className="relative" ref={dropdownRef}>
                  <button
                    ref={accountButtonRef}
                    type="button"
                    onClick={() => { setMobileMenuOpen(false); setShowDropdown(!showDropdown); }}
                    onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.repeat && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); const last = e.key === 'ArrowUp'; setMobileMenuOpen(false); setShowDropdown(true); requestAnimationFrame(() => { const items = document.querySelectorAll<HTMLElement>('#pu-account-menu [role="menuitem"]'); items[last ? items.length - 1 : 0]?.focus(); }); } }}
                    aria-haspopup="menu" aria-expanded={showDropdown} aria-controls="pu-account-menu" title={accountLabel} aria-label={`${lang === 'en' ? 'Account' : 'Akun'} ${accountLabel}`} className="flex items-center gap-1 px-1.5 min-[340px]:px-2 sm:px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors min-h-[44px] min-w-0 max-w-full whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap">
                      <span className="pu-account-email hidden sm:block text-slate-900 text-sm font-semibold truncate max-w-[150px] lg:max-w-[170px]">
                        {accountLabel}
                      </span>
                      {!subscription && (
                        <span className="pu-account-short sm:hidden text-slate-900 text-xs font-semibold truncate max-w-[84px]">
                          {accountShort}
                        </span>
                      )}
                      {subscription &&
                        (() => {
                          const sub = subscription;
                          const expiresAt = subExpiresAt;
                          const isExpired = subExpired;
                          const isTrial = sub.planId === 'free_trial';
                          const remainingDays = Math.max(0, Math.ceil((expiresAt - nowMs) / (1000 * 60 * 60 * 24)));
                          const subText = isExpired
                            ? (lang === 'en' ? 'Expired' : 'Kedaluwarsa')
                            : isTrial
                            ? (lang === 'en' ? 'Trial' : 'Uji Coba')
                            : remainingDays === 0
                            ? (lang === 'en' ? 'PRO · today' : 'PRO · hari ini')
                            : remainingDays > 3650
                            ? 'PRO'
                            : `PRO · ${remainingDays} ${lang === 'en' ? 'd' : 'hr'}`;
                          const subColor = isExpired
                            ? 'text-rose-600'
                            : isTrial
                            ? 'text-emerald-600'
                            : 'text-[#2563EB]';
                          return (
                            <span className={`text-[11px] sm:text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${subColor}`}>
                              {subText}
                            </span>
                          );
                        })()}
                    </div>
                    <ChevronDown aria-hidden="true" className="hidden min-[340px]:block w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  {showDropdown && (
                    <div id="pu-account-menu" role="menu" aria-label={lang === 'en' ? 'Account menu' : 'Menu akun'}
                      onKeyDown={(e) => {
                        // Tombol komposisi IME dan shortcut
                        // ber-modifier (Ctrl+Tab pindah tab browser,
                        // Ctrl+Home/End, Alt+panah) bukan perintah
                        // menu: dulu di-preventDefault, menu tertutup,
                        // dan fokus dipindah paksa. Hanya Tab polos/
                        // Shift+Tab dan panah/Home/End polos yang
                        // ditangani menu akun.
                        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                        const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
                        const idx = items.indexOf(document.activeElement as HTMLElement);
                        if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                          // Menu unmount saat Tab: tanpa ini fokus jatuh
                          // ke body dan Tab berikutnya mulai dari atas.
                          // Shift+Tab kembali ke chip akun; Tab lanjut ke
                          // hamburger (mobile) atau elemen fokus pertama
                          // konten utama (desktop, hamburger tersembunyi).
                          e.preventDefault();
                          setShowDropdown(false);
                          if (e.shiftKey) { accountButtonRef.current?.focus(); return; }
                          const toggle = mobileToggleRef.current;
                          if (toggle && toggle.offsetParent !== null) { toggle.focus(); return; }
                          document.querySelector<HTMLElement>('#main-content a[href], #main-content button:not([disabled]), #main-content input:not([disabled]), #main-content select:not([disabled]), #main-content textarea:not([disabled]), #main-content [tabindex]:not([tabindex="-1"])')?.focus();
                          return;
                        }
                        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
                          || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !items.length) return;
                        e.preventDefault();
                        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
                          : (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                        items[next]?.focus();
                      }}
                      className="pu-dropdown pu-account-menu absolute right-0 mt-2 w-56 max-w-[calc(100vw-4.25rem)] bg-white border border-slate-200/90 rounded-2xl shadow-xl shadow-slate-900/10 py-1.5 z-50">
                      <div className="px-4 py-2 border-b border-slate-100 mb-1">
                        <div className="text-sm font-semibold text-slate-900 truncate">{accountLabel}</div>
                        <div className={`text-[11px] font-bold uppercase tracking-wide ${subExpired ? 'text-rose-600' : 'text-[#2563EB]'}`}>{subscription ? (subExpired ? (lang === 'en' ? 'Expired' : 'Kedaluwarsa') : subPlanId === 'free_trial' ? t('nav.freeTrial') : 'PRO') : (lang === 'en' ? 'Free account' : 'Akun gratis')}</div>
                      </div>
                      <Link
                        onClick={closeMenuAndFocusMain}
                        to="/app/dashboard"
                        role="menuitem"
                        className="flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-medium text-slate-700 hover:text-[#2563EB] hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-blue-50 focus-visible:text-[#2563EB] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] transition-colors"
                      >
                        <LayoutDashboard aria-hidden="true" className="w-4 h-4" /> Dashboard
                      </Link>
                      <Link
                        onClick={closeMenuAndFocusMain}
                        to="/app/profile"
                        role="menuitem"
                        className="flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-medium text-slate-700 hover:text-[#2563EB] hover:bg-slate-50 focus-visible:outline-none focus-visible:bg-blue-50 focus-visible:text-[#2563EB] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] transition-colors"
                      >
                        <Settings aria-hidden="true" className="w-4 h-4" /> {t('nav.accountSettings')}
                      </Link>
                      <div aria-hidden="true" className="h-px bg-slate-100 my-1" />
                      <button
                        type="button"
                        onClick={() => {
                          setShowDropdown(false);
                          handleLogout();
                        }}
                        role="menuitem" className="w-full flex items-center gap-2.5 px-4 min-h-[44px] text-sm font-medium text-rose-600 hover:bg-rose-50 focus-visible:outline-none focus-visible:bg-rose-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2563EB] transition-colors text-left"
                      >
                        <LogOut aria-hidden="true" className="w-4 h-4" /> {t('nav.logout')}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="pu-login-link hidden sm:inline-flex min-h-[44px] items-center px-3 py-2 rounded-lg text-slate-600 hover:text-slate-900 transition-colors text-sm font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register?plan=free_trial" onClick={() => saveSelectedPlan('free_trial')}
                    className="pu-trial-link inline-flex min-h-[44px] items-center bg-[#2563EB] hover:bg-[#1D4ED8] text-white px-3 sm:px-4 py-2.5 rounded-xl font-semibold text-[11px] sm:text-sm transition-colors shadow-sm shadow-blue-600/20 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {t('nav.trial')}
                  </Link>
                </>
              )}

              {/* Mobile Menu Toggle */}
              <button
                ref={mobileToggleRef}
                type="button"
                onClick={() => { setShowDropdown(false); setMobileMenuOpen((v) => !v); }}
                onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.repeat && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); const last = e.key === 'ArrowUp'; setShowDropdown(false); setMobileMenuOpen(true); requestAnimationFrame(() => { const items = document.querySelectorAll<HTMLElement>('#pu-nav-drawer a[href], #pu-nav-drawer button:not([disabled])'); items[last ? items.length - 1 : 0]?.focus(); }); } }}
                aria-expanded={mobileMenuOpen} aria-controls="pu-nav-drawer" className="pu-nav-toggle lg:hidden inline-flex items-center justify-center w-11 h-11 shrink-0 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                aria-label={mobileMenuOpen ? (lang === 'en' ? 'Close menu' : 'Tutup menu') : (lang === 'en' ? 'Open menu' : 'Buka menu')}
              >
                {mobileMenuOpen ? <X aria-hidden="true" className="w-5 h-5" /> : <Menu aria-hidden="true" className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div id="pu-nav-drawer" role="group" aria-label={lang === 'en' ? 'Navigation menu' : 'Menu navigasi'}
              onKeyDown={(e) => {
                // Selaras menu akun: tombol komposisi IME dan
                // shortcut ber-modifier (Ctrl+Tab, Ctrl+Home/End,
                // Alt+panah) tidak dibajak drawer; hanya Tab polos/
                // Shift+Tab dan panah/Home/End polos yang jalan.
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
                const idx = items.indexOf(document.activeElement as HTMLElement);
                if (!items.length) return;
                // Panah/Home/End di drawer selaras menu akun: dulu
                // hanya Tab yang jalan, pengguna keyboard yang
                // membuka drawer dengan Enter harus Tab satu-satu
                // melewati semua tautan. Berputar di tepi drawer.
                if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
                  && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
                  e.preventDefault();
                  const next = e.key === 'Home' || (e.key === 'ArrowDown' && idx < 0) ? 0
                    : e.key === 'End' || (e.key === 'ArrowUp' && idx < 0) ? items.length - 1
                    : (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                  items[next]?.focus();
                  return;
                }
                if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
                // Fokus belum di item mana pun (klik padding drawer):
                // Tab lama lolos ke konten utama tetapi drawer sticky
                // tetap terbuka menutupi konten, Shift+Tab kembali ke
                // hamburger dengan drawer tetap terbuka. Samakan tepi
                // drawer: Tab menutup lalu ke konten, Shift+Tab
                // menutup lalu ke hamburger.
                if (idx < 0) {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  if (e.shiftKey) mobileToggleRef.current?.focus();
                  else focusFirstInMain();
                  return;
                }
                // Tab melewati tepi drawer menutupnya: sebelumnya
                // fokus pindah ke konten utama tetapi drawer sticky
                // tetap terbuka menutupi konten yang sedang dibaca
                // keyboard. Shift+Tab dari item pertama kembali ke
                // hamburger; Tab dari item terakhir lanjut ke elemen
                // fokus pertama konten utama (atau main itu sendiri).
                if (e.shiftKey && idx === 0) {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  mobileToggleRef.current?.focus();
                } else if (!e.shiftKey && idx === items.length - 1) {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  focusFirstInMain();
                }
              }}
              className="pu-nav-drawer pu-drawer lg:hidden pb-4 pt-2 border-t border-slate-100 space-y-1 animate-fadeIn motion-reduce:animate-none max-h-[calc(100dvh-4.5rem)] overflow-y-auto overscroll-contain">
              {navLinks.map((item) => {
                const active = isNavActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    onClick={closeMenuAndFocusMain}
                    onMouseEnter={() => preloadRoute(item.to)}
                    onFocus={() => preloadRoute(item.to)}
                    className={`flex items-center min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                      active
                        ? 'bg-blue-50 text-[#2563EB]'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <Link
                to="/contact"
                onClick={closeMenuAndFocusMain}
                onMouseEnter={() => preloadRoute('/contact')}
                onFocus={() => preloadRoute('/contact')}
                aria-current={isNavActive('/contact') ? 'page' : undefined}
                className={`flex items-center min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${isNavActive('/contact') ? 'bg-blue-50 text-[#2563EB]' : 'text-slate-700 hover:bg-slate-50'}`}
              >
                {lang === 'en' ? 'Contact' : 'Kontak'}
              </Link>


              {!isAuth && (
                <div className="pt-2 flex items-center gap-2">
                  <Link
                    to="/login"
                    onClick={closeMenuAndFocusMain}
                    className="flex-1 inline-flex min-h-[44px] items-center justify-center py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register?plan=free_trial" onClick={() => { saveSelectedPlan('free_trial'); setMobileMenuOpen(false); }}
                    className="flex-1 inline-flex min-h-[44px] items-center justify-center py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2"
                  >
                    {lang === 'en' ? 'Start Free Trial' : 'Mulai Uji Coba'}
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </nav>

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="pu-container flex-1 flex flex-col min-w-0 outline-none scroll-mt-20">{children}</main>

      {/* Unified Light Footer — omitted entirely on payment/checkout so the
          page stays focused (no Produk/Perusahaan/Legal columns).
          Print: header sticky, footer, float WhatsApp, dan
          skip-link disembunyikan (print:hidden) agar cetakan
          halaman (harga/FAQ/legal) tidak tertimpa chrome layar;
          konten main tetap tercetak utuh. */}
      {!hideFooter && (
      <footer onClickCapture={closeMenusOnLink} className={`print:hidden border-t border-slate-200/80 bg-white pt-6 sm:pt-8 ${whatsapp ? 'pu-footer-wa' : 'pu-footer'}`}>
        <div className="pu-footer-inner max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-2 md:grid-cols-4 gap-x-5 gap-y-4 md:gap-y-6">
          <div className="col-span-2 md:col-span-1">
            <div className="pu-brand-footer mb-3 min-w-0 [&_a]:rounded-xl [&_a]:focus-visible:outline-none [&_a]:focus-visible:ring-2 [&_a]:focus-visible:ring-[#2563EB] [&_a]:focus-visible:ring-offset-2">
              <BrandLogo to="/" appName={brandName} tagline={customTagline} />
            </div>
            <p className="max-w-none line-clamp-none break-words text-slate-500 text-sm leading-relaxed">
              <span>{`${(customTagline || t('brand.tagline')).replace(/[.,;:\s]+$/, "")}.`}</span>{" "}
              <span>{lang === 'en' ? 'A personal finance app that helps you manage budgets, bills, investments, and net worth neatly.' : 'Aplikasi keuangan pribadi untuk mengelola anggaran, tagihan, investasi, dan kekayaan bersih dengan rapi.'}</span>
            </p>
            <div className="mt-3 space-y-0.5 text-sm text-slate-600">
              {contactEmailValid && (
                <a href={`mailto:${contactEmail}`} className="flex min-h-[44px] items-center gap-2 hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md break-all">
                  <Mail aria-hidden="true" className="w-4 h-4 shrink-0" /> {contactEmail}
                </a>
              )}
              {siteAddress && (
                <div className="flex min-h-[44px] min-w-0 items-center gap-2">
                  <MapPin aria-hidden="true" className="w-4 h-4 shrink-0" /> <span className="min-w-0 break-words [overflow-wrap:anywhere]">{siteAddress}</span>
                </div>
              )}
            </div>
            <SocialIcons socials={socials} className="mt-3" lang={lang} />
          </div>

          <div>
            <h2 className="font-bold text-slate-900 text-sm mb-1">{lang === 'en' ? 'Product' : 'Produk'}</h2>
            <ul className="text-sm text-slate-500">
              <li><Link to="/features" onMouseEnter={() => preloadRoute('/features')} onFocus={() => preloadRoute('/features')} aria-current={isNavActive('/features') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Features' : 'Fitur'}</Link></li>
              <li><Link to="/pricing" onMouseEnter={() => preloadRoute('/pricing')} onFocus={() => preloadRoute('/pricing')} aria-current={isNavActive('/pricing') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Pricing' : 'Harga'}</Link></li>
              <li><Link to="/landing/pro" onMouseEnter={() => preloadRoute('/landing/pro')} onFocus={() => preloadRoute('/landing/pro')} aria-current={isNavActive('/landing/pro') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">Portal Uang Pro</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="font-bold text-slate-900 text-sm mb-1">{lang === 'en' ? 'Company' : 'Perusahaan'}</h2>
            <ul className="text-sm text-slate-500">
              <li><Link to="/about" onMouseEnter={() => preloadRoute('/about')} onFocus={() => preloadRoute('/about')} aria-current={isNavActive('/about') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'About Us' : 'Tentang Kami'}</Link></li>
              <li><Link to="/visi-misi" onMouseEnter={() => preloadRoute('/visi-misi')} onFocus={() => preloadRoute('/visi-misi')} aria-current={isNavActive('/visi-misi') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Vision & Mission' : 'Visi Misi'}</Link></li>
              <li><Link to="/blog" onMouseEnter={() => preloadRoute('/blog')} onFocus={() => preloadRoute('/blog')} aria-current={isNavActive('/blog') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">Blog</Link></li>
              <li><Link to="/program-afiliasi" onMouseEnter={() => preloadRoute('/program-afiliasi')} onFocus={() => preloadRoute('/program-afiliasi')} aria-current={isNavActive('/program-afiliasi') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Affiliate Program' : 'Program Afiliasi'}</Link></li>
              <li><Link to="/contact" onMouseEnter={() => preloadRoute('/contact')} onFocus={() => preloadRoute('/contact')} aria-current={isNavActive('/contact') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Contact' : 'Kontak'}</Link></li>
              <li><Link to="/faq" onMouseEnter={() => preloadRoute('/faq')} onFocus={() => preloadRoute('/faq')} aria-current={isNavActive('/faq') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'FAQ' : 'Tanya Jawab'}</Link></li>
            </ul>
          </div>

          <div className="col-span-2 md:col-span-1 border-t border-slate-100 pt-3 md:border-0 md:pt-0">
            <h2 className="font-bold text-slate-900 text-sm mb-1">Legal</h2>
            <ul className="grid grid-cols-2 gap-x-5 text-sm text-slate-500 md:block">
              <li><Link to="/legal/privacy" onMouseEnter={() => preloadRoute('/legal/privacy')} onFocus={() => preloadRoute('/legal/privacy')} aria-current={isNavActive('/legal/privacy') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Privacy Policy' : 'Kebijakan Privasi'}</Link></li>
              <li><Link to="/legal/terms" onMouseEnter={() => preloadRoute('/legal/terms')} onFocus={() => preloadRoute('/legal/terms')} aria-current={isNavActive('/legal/terms') ? 'page' : undefined} className="flex min-h-[44px] items-center hover:text-[#2563EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-md">{lang === 'en' ? 'Terms & Conditions' : 'Syarat & Ketentuan'}</Link></li>
            </ul>
          </div>
        </div>

        <div className="pu-footer-inner max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] leading-relaxed text-slate-600">
          {/* Tahun dari nowMs (disegarkan syncAuth saat kembali ke tab),
              bukan new Date() render, agar konsisten dengan chip. */}
          <span className="pu-copyright min-w-0 break-words [overflow-wrap:anywhere]" title={`${brandName}. ${lang === 'en' ? 'All rights reserved.' : 'Seluruh hak cipta dilindungi.'}`}>&copy; {Number(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric'}).format(new Date(nowMs)))} {brandName}. {lang === 'en' ? 'All rights reserved.' : 'Seluruh hak cipta dilindungi.'}</span>


          {appVersion && <span title={`v${appVersion}`} className="font-mono min-w-0 max-w-[45%] truncate whitespace-nowrap rounded-full bg-slate-50 border border-slate-100 px-2 py-0.5 text-slate-600">v{appVersion}</span>}
        </div>
      </footer>
      )}

      {/* Floating WhatsApp Button */}
      {!hideFooter && whatsapp && isSafeUrl(whatsapp) && (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          className="pu-wa fixed print:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1.25rem,env(safe-area-inset-right))] z-40 bg-[#25D366] text-white w-12 h-12 rounded-full shadow-lg shadow-[#25D366]/25 hover:scale-105 hover:bg-[#20bd5a] transition-all motion-reduce:transition-none motion-reduce:hover:scale-100 flex items-center justify-center group"
          aria-label={lang === 'en' ? 'WhatsApp Admin (opens in new tab)' : 'WhatsApp Admin (buka tab baru)'}
        >
          <FaWhatsapp aria-hidden="true" className="w-6 h-6" />
          <span className="absolute right-full mr-3 bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity whitespace-nowrap pointer-events-none shadow-md hidden md:block">
            {lang === 'en' ? 'Contact Admin' : 'Hubungi Admin'}
          </span>
        </a>
      )}
    </div>
  );
};
