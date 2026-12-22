import { Shield, Banknote, Link2, KeyRound, MapPin, Flag, Image, FileText, MessageCircle } from 'lucide-react';
import { Link } from '../lib/router';
import { SEO_PAGES, useSEO } from '../lib/seo';
import Breadcrumb from '../components/navigation/Breadcrumb';
import { PIACPRO_FEELING_LINE } from '../lib/motto';

const TIPS = [
  { icon: Banknote, title: 'Ne utalj előre ismeretlennek', text: 'Ha valaki előreutalást, foglalót, regisztrációs díjat, kriptót vagy ajándékkártyát kér, állj meg. Ez csalás jele lehet.' },
  { icon: Link2, title: 'Ne kattints külső linkre', text: 'Fizetési vagy futár-/szállítási linket a PiacPro nem küld üzenetben, és futárt sem rendel senki helyett. Aki ilyet küld, az nem a PiacPro — a beszélgetés maradjon az oldalon.' },
  { icon: KeyRound, title: 'Kódot soha ne adj meg', text: 'SMS, e-mail vagy banki kódot, jelszót senkinek ne küldj. A PiacPro ilyet nem kér.' },
  { icon: MapPin, title: 'Személyes átvétel nyilvános helyen', text: 'Találkozzatok forgalmas, nyilvános helyen, nézd meg a terméket, és csak utána fizess.' },
  { icon: Flag, title: 'Használd a Jelentés gombot', text: 'Gyanús hirdetést, állást vagy üzenetet jelents. A csalásfigyelő is jelöl, de ember dönt.' },
  { icon: Image, title: 'Kép csak engedéllyel', text: 'Chatben fotót csak a partnered engedélyével küldhetsz, egy engedély egy képre szól. Ez cserefelajánlásnál is véd.' },
  { icon: FileText, title: 'Önéletrajz csak álláschatben', text: 'Önéletrajzot csak álláshirdetésnél vagy álláskeresésnél indított beszélgetésben csatolj. Nem nyilvános, csak a résztvevők látják.' },
  { icon: MessageCircle, title: 'Nézd meg a profilt', text: 'Értékelés, rang, sikerek és ellenőrzött jelvény segít, de egyik sem garancia. Új fióknál és túl olcsó árnál légy óvatos.' },
];
export default function SafetyPage() {
  useSEO(SEO_PAGES.safety);
  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-8">
      <Breadcrumb items={[{ label: 'Főoldal', path: '/' }, { label: 'Biztonsági tippek' }]} />
      <div className="piac-dark-hero text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center bg-[#7a1f2b]/10 border border-[#7a1f2b]/25">
          <Shield className="w-7 h-7 text-[#7a1f2b]" aria-hidden="true" />
        </div>
        <h1 className="text-2xl md:text-3xl font-black" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>Biztonsági tippek csalás ellen</h1>
        <p className="text-sm text-[#6b5f52] leading-relaxed max-w-lg mx-auto">A PiacPrón nincs online fizetés, pénzt nem kezelünk és futárt sem rendelünk: szállításnál az eladó adja fel maga a csomagot. A legbiztonságosabb a személyes átvétel és a beszélgetés az oldalon belül.</p>
        <p className="text-xs text-[#6b5f52] leading-relaxed max-w-lg mx-auto">{PIACPRO_FEELING_LINE}</p>
      </div>
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-label="Biztonsági tippek">
        {TIPS.map(({ icon: Icon, title, text }) => (
          <article key={title} className="piac-card rounded-3xl p-5 space-y-2">
            <Icon className="w-6 h-6 text-[#7a1f2b]" aria-hidden="true" />
            <h2 className="font-bold text-sm">{title}</h2>
            <p className="text-sm text-[#6b5f52] leading-relaxed">{text}</p>
          </article>
        ))}
      </section>
      <div className="flex flex-wrap gap-3 justify-center">
        <Link to="/hogyan-mukodik" className="px-5 py-3 rounded-xl text-white text-sm font-medium" style={{ background: '#7a1f2b' }}>Képes útmutató</Link>
        <Link to="/rules" className="px-5 py-3 rounded-xl piac-pill text-sm font-medium">Szabályzat</Link>
        <Link to="/adatvedelem" className="px-5 py-3 rounded-xl piac-pill text-sm font-medium">Adatvédelem</Link>
      </div>
    </div>
  );
}
