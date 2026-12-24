import { useState } from 'react';
import {
  BarChart3, Briefcase, CheckCircle2, ChevronDown, Eye, Heart,
  MessageCircle, Package, Sprout, Star, Trophy,
} from 'lucide-react';
import type { ProfileCompleteness } from '../../lib/profileCompleteness';
import type { ListingStat, SuccessTimelineItem } from '../../lib/profileFollow';
import { formatRelativeTime } from '../../lib/utils';

const CARD = 'rounded-piac-lg border border-piac-line bg-piac-paper p-5 lg:px-6 lg:py-5 lg:rounded-2xl shadow-piac';
const MUTED = 'text-piac-muted';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piac-burgundy focus-visible:ring-offset-2';

const SUCCESS_ICONS: Record<SuccessTimelineItem['kind'], typeof Package> = {
  sold: CheckCircle2,
  job: Briefcase,
  producer_order: Sprout,
  rating: Star,
};

/**
 * Profil betekintés: teljesség (csak saját profilnál, részletesen),
 * nyilvános sikerek idővonala személyes adat nélkül, és saját
 * hirdetésstatisztika összecsukhatóan, hogy mobilon ne legyen zsúfolt.
 */
export default function ProfileInsights({
  isOwnProfile,
  completeness,
  successes,
  stats,
  onEditProfile,
  navigate,
}: {
  isOwnProfile: boolean;
  completeness: ProfileCompleteness | null;
  successes: SuccessTimelineItem[];
  stats: ListingStat[] | null;
  onEditProfile: () => void;
  navigate: (path: string) => void;
}) {
  const [statsOpen, setStatsOpen] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [showAllSuccess, setShowAllSuccess] = useState(false);
  const visibleSuccess = showAllSuccess ? successes : successes.slice(0, 5);
  const showCompleteness = Boolean(isOwnProfile && completeness && completeness.missing.length > 0);
  const totals = (stats ?? []).reduce(
    (acc, row) => ({
      views: acc.views + row.views,
      favorites: acc.favorites + row.favorites,
      messages: acc.messages + row.messages,
    }),
    { views: 0, favorites: 0, messages: 0 },
  );

  return (
    <div className="grid items-start gap-6 lg:gap-4 lg:grid-cols-2">
      {/* ── Profil teljessége: csak a tulajdonos látja részletesen ── */}
      {showCompleteness && completeness && (
        <section aria-labelledby="profile-completeness-title" className={CARD}>
          <h2 id="profile-completeness-title" className="flex items-center gap-2 font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">
            <Trophy className="h-5 w-5 text-piac-burgundy" aria-hidden="true" />
            Profilod teljessége: {completeness.percent}%
          </h2>
          <div
            className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#f0e4cf]"
            role="progressbar"
            aria-valuenow={completeness.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Profil teljessége ${completeness.percent} százalék`}
          >
            <div className="h-full rounded-full bg-piac-burgundy transition-all" style={{ width: `${completeness.percent}%` }} />
          </div>
          {completeness.missing.length ? (
            <>
              <p className={`mt-3 text-sm ${MUTED}`}>
                Ezek hiányoznak még a bizalomhoz. Csak te látod ezt a listát.
              </p>
              <ul className="mt-2 space-y-2">
                {completeness.missing.map((item) => (
                  <li key={item.key} className="rounded-2xl border border-piac-line bg-piac-ivory px-3 py-2">
                    <span className="block text-sm font-bold text-piac-graphite">
                      {item.label} <span className="font-semibold text-piac-burgundy">+{item.weight}%</span>
                    </span>
                    <span className={`block text-xs ${MUTED}`}>{item.hint}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={onEditProfile}
                className={`mt-3 inline-flex min-h-[44px] lg:min-h-[38px] items-center rounded-full bg-piac-burgundy px-4 py-2 text-sm font-bold text-white hover:bg-piac-burgundy-dark ${FOCUS}`}
              >
                Kiegészítem a profilom
              </button>
            </>
          ) : (
            <p className="mt-3 text-sm font-semibold text-piac-graphite">
              Teljes a profilod. Így könnyű megbízni benned.
            </p>
          )}
        </section>
      )}

      {/* ── Sikerek idővonala: nyilvános, személyes adat nélkül ── */}
      <section aria-labelledby="profile-success-title" className={CARD}>
        <h2 id="profile-success-title" className="font-serif">
          <button
            type="button"
            aria-expanded={successOpen}
            aria-controls="profile-success-body"
            onClick={() => setSuccessOpen((v) => !v)}
            className={`flex min-h-[44px] lg:min-h-[38px] w-full items-center gap-2 rounded-2xl text-left text-xl lg:text-[17px] font-bold text-piac-graphite ${FOCUS}`}
          >
            <Trophy className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />
            <span className="flex-1">{isOwnProfile ? 'Sikereim' : 'Sikerek'}{' '}<span className={`text-sm font-semibold ${MUTED}`}>({successes.length})</span></span>
            <span className={`text-xs font-semibold ${MUTED}`}>{successOpen ? 'Összecsukás' : 'Megnyitás'}</span>
            <ChevronDown className={`h-5 w-5 shrink-0 text-piac-burgundy transition-transform duration-300 ${successOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        </h2>
        {!successOpen && successes[0] && (
          <p className={`mt-1 truncate text-xs ${MUTED}`}>Legutóbbi: {successes[0].title} · {formatRelativeTime(successes[0].at)}</p>
        )}
        <div id="profile-success-body" hidden={!successOpen}>
        {visibleSuccess.length ? (
          <>
            <ol className="mt-4 lg:mt-3 space-y-1">
              {visibleSuccess.map((item) => {
                const Icon = SUCCESS_ICONS[item.kind];
                const content = (
                  <>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-piac-burgundy/10 text-piac-burgundy">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-piac-graphite">{item.title}</span>
                      {item.detail && <span className={`block truncate text-xs ${MUTED}`}>{item.detail}</span>}
                    </span>
                    <span className={`shrink-0 text-xs ${MUTED}`}>{formatRelativeTime(item.at)}</span>
                  </>
                );
                return (
                  <li key={item.id}>
                    {item.path ? (
                      <button
                        type="button"
                        onClick={() => navigate(item.path!)}
                        className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-piac-ivory ${FOCUS}`}
                      >
                        {content}
                      </button>
                    ) : (
                      <div className="flex min-h-[52px] items-center gap-3 px-2 py-2">{content}</div>
                    )}
                  </li>
                );
              })}
            </ol>
            {successes.length > 5 && (
              <button
                type="button"
                aria-expanded={showAllSuccess}
                onClick={() => setShowAllSuccess((v) => !v)}
                className={`mt-2 min-h-[44px] lg:min-h-[38px] rounded-full px-3 text-sm font-bold text-piac-burgundy underline ${FOCUS}`}
              >
                {showAllSuccess ? 'Kevesebb mutatása' : `Mind a ${successes.length} siker mutatása`}
              </button>
            )}
          </>
        ) : (
          <p className={`mt-3 text-sm ${MUTED}`}>
            {isOwnProfile
              ? 'Az első eladásod, munkád vagy teljesített rendelésed itt fog látszódni.'
              : 'Még nincs nyilvános siker ezen a profilon.'}
          </p>
        )}
        </div>
      </section>

      {/* ── Saját statisztika: csak tulajdonos, összecsukható ── */}
      {isOwnProfile && (
        <section aria-labelledby="profile-stats-title" className={`${CARD}${showCompleteness ? ' lg:col-span-2' : ''}`}>
          <h2 id="profile-stats-title" className="font-serif">
            <button
              type="button"
              aria-expanded={statsOpen}
              aria-controls="profile-stats-body"
              onClick={() => setStatsOpen((v) => !v)}
              className={`flex min-h-[44px] lg:min-h-[38px] w-full items-center gap-2 rounded-2xl text-left text-xl lg:text-[17px] font-bold text-piac-graphite ${FOCUS}`}
            >
              <BarChart3 className="h-5 w-5 shrink-0 text-piac-burgundy" aria-hidden="true" />
              <span className="flex-1">Hirdetéseim statisztikája</span>
              <span className={`text-xs font-semibold ${MUTED}`}>{statsOpen ? 'Összecsukás' : 'Megnyitás'}</span>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-piac-burgundy transition-transform duration-300 ${statsOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
          </h2>
          {!statsOpen && stats && stats.length > 0 && (
            <p className={`mt-1 text-xs ${MUTED}`}>{totals.views} megtekintés · {totals.favorites} kedvenc · {totals.messages} üzenet összesen</p>
          )}
          <div id="profile-stats-body" hidden={!statsOpen}>
            {stats === null ? (
              <p className={`mt-3 text-sm ${MUTED}`}>
                A statisztika hamarosan elérhető, még egy adatbázis-frissítés kell hozzá.
              </p>
            ) : stats.length === 0 ? (
              <p className={`mt-3 text-sm ${MUTED}`}>Még nincs hirdetésed, ezért statisztika sincs.</p>
            ) : (
              <>
                <div className="mt-4 lg:mt-3 grid grid-cols-3 gap-3">
                  {[
                    { label: 'Megtekintés', value: totals.views, Icon: Eye },
                    { label: 'Kedvenc', value: totals.favorites, Icon: Heart },
                    { label: 'Üzenet', value: totals.messages, Icon: MessageCircle },
                  ].map(({ label, value, Icon }) => (
                    <div key={label} className="rounded-2xl border border-piac-line bg-piac-ivory p-3 text-center">
                      <Icon className="mx-auto h-4 w-4 text-piac-burgundy" aria-hidden="true" />
                      <span className="mt-1 block font-serif text-xl lg:text-[17px] font-bold text-piac-graphite">{value}</span>
                      <span className={`block text-xs ${MUTED}`}>{label} összesen</span>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 space-y-2">
                  {stats.map((row) => (
                    <li key={row.listing_id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/listing/${row.listing_id}`)}
                        className={`flex min-h-[52px] w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-piac-line bg-piac-ivory px-3 py-2 text-left hover:border-piac-burgundy/40 ${FOCUS}`}
                      >
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-piac-graphite">{row.title}</span>
                        <span className={`inline-flex items-center gap-1 text-xs ${MUTED}`}>
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> {row.views}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-xs ${MUTED}`}>
                          <Heart className="h-3.5 w-3.5" aria-hidden="true" /> {row.favorites}
                        </span>
                        <span className={`inline-flex items-center gap-1 text-xs ${MUTED}`}>
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> {row.messages}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className={`mt-2 text-xs ${MUTED}`}>
                  Valós adat a szerverről: megtekintés, kedvencnek jelölés és beérkező üzenet.
                </p>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
