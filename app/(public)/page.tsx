import Link from 'next/link';
import Image from 'next/image';
import { Images, CheckCircle2, ArrowRight } from 'lucide-react';
import { createClient } from '@/utils/supabase/server';
import { parseVillaImages } from '@/utils/formatters';
import { CONTACT } from '@/utils/contact';
import OpenFreeMap from '@/components/map/OpenFreeMap';

type VillaRow = {
  id: string;
  name: string;
  description: string | null;
  category_type: string[] | null;
  image_url: string | null;
  inclusions: string[] | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  map_zoom: number | null;
  packages?: { rate_tiers?: { base_pax: number | null }[] | null }[] | null;
};

const FALLBACK_IMAGE = '/room images/joy-villa.jpg';

/** Largest guest tier the villa is priced for, e.g. 100 */
function capacityOf(villa: VillaRow): number | null {
  const tiers = (villa.packages || []).flatMap((p) => p.rate_tiers || []);
  const max = Math.max(0, ...tiers.map((t) => Number(t.base_pax) || 0));
  return max > 0 ? max : null;
}

function categoryLine(categories: string[] | null): string {
  const lower = (categories || []).map((c) => c.toLowerCase());
  if (lower.includes('events') && lower.includes('accommodation')) return 'Events and overnight stays';
  if (lower.includes('events')) return 'Events';
  if (lower.includes('accommodation')) return 'Overnight stays';
  return '';
}

export default async function HomePage() {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('villas')
    .select(
      'id, name, description, category_type, image_url, inclusions, address, latitude, longitude, map_zoom, packages(rate_tiers(base_pax))'
    )
    .order('name', { ascending: true });

  let villas = (data || []) as VillaRow[];
  if (error) {
    // The joined query can fail while the schema cache refreshes; fall back to villas alone
    const fallback = await supabase
      .from('villas')
      .select('id, name, description, category_type, image_url, inclusions, address, latitude, longitude, map_zoom')
      .order('name', { ascending: true });
    villas = (fallback.data || []) as VillaRow[];
  }
  const loadFailed = villas.length === 0 && Boolean(error);

  // Hero: one tile per villa, each with its own cover photo, name and capacity
  const heroTiles = villas.slice(0, 2).map((villa) => ({
    id: villa.id,
    name: villa.name,
    image: parseVillaImages(villa.image_url)[0] || FALLBACK_IMAGE,
    capacity: capacityOf(villa),
  }));

  const maxCapacity = Math.max(0, ...villas.map((v) => capacityOf(v) || 0)) || null;
  const primaryVilla = villas[0];

  return (
    <section className="mx-auto max-w-6xl w-full space-y-24 animate-fadeIn font-sans">
      {/* Hero */}
      <div className="grid gap-10 lg:gap-14 lg:grid-cols-12 items-center">
        <div className="lg:col-span-6 space-y-8">
          <div className="space-y-5">
            <h2 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold tracking-tight text-gray-900 dark:text-gray-100 leading-[1.1] text-balance">
              Private pool villas for parties and overnight stays
            </h2>

            <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 leading-relaxed max-w-xl">
              Birthdays, weddings, company outings and family stays in Ma-a, Davao City.
{' '}
              Private pools, karaoke and function halls
              {maxCapacity ? `, for groups of up to ${maxCapacity} guests.` : '.'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <a href="#villas-list" className="neu-btn-primary px-7 py-3.5 text-base text-center inline-block">
              See the villas
            </a>
            <Link href="/my-bookings" className="neu-btn px-7 py-3.5 text-base font-medium text-center inline-block">
              Find my booking
            </Link>
          </div>
        </div>

        {heroTiles.length > 0 && (
          <div className="lg:col-span-6 grid grid-cols-12 gap-3 h-[320px] sm:h-[440px]">
            {heroTiles.map((tile, idx) => (
              <Link
                key={tile.id}
                href={`/villas/${tile.id}`}
                className={`${
                  heroTiles.length === 1 ? 'col-span-12' : idx === 0 ? 'col-span-7' : 'col-span-5'
                } relative overflow-hidden rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]`}
              >
                <Image
                  src={tile.image}
                  alt={`${tile.name}`}
                  fill
                  priority={idx === 0}
                  sizes={idx === 0 ? '(max-width: 1024px) 60vw, 420px' : '(max-width: 1024px) 40vw, 300px'}
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 text-white">
                  {tile.capacity && (
                    <p className="text-xs font-medium text-white/85">Up to {tile.capacity} guests</p>
                  )}
                  <p className="text-base font-semibold leading-snug">{tile.name}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Villas */}
      <div id="villas-list" className="space-y-10 scroll-mt-24">
        <div className="max-w-2xl space-y-2">
          <h3 className="text-3xl sm:text-4xl font-semibold text-gray-900 dark:text-gray-100 tracking-tight">
            The villas
          </h3>
          <p className="text-base text-gray-600 dark:text-gray-300">
            Open one to see every photo, the open dates and the price for your group.
          </p>
        </div>

        {loadFailed && (
          <p className="text-sm text-gray-700 dark:text-gray-200 neu-inset p-4 max-w-xl">
            The villas didn&apos;t load. Refresh the page, or{' '}
            <a
              href={CONTACT.messengerUrl}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-emerald-700 hover:underline underline-offset-4"
            >
              message us on Messenger
            </a>{' '}
            to book.
          </p>
        )}

        <div className="grid gap-x-8 gap-y-14 md:grid-cols-2">
          {villas.map((villa) => {
            const album = parseVillaImages(villa.image_url);
            const primaryImg = album[0] || FALLBACK_IMAGE;
            const capacity = capacityOf(villa);
            const meta = [categoryLine(villa.category_type), capacity ? `up to ${capacity} guests` : '']
              .filter(Boolean)
              .join(', ');

            return (
              <article key={villa.id} className="group flex flex-col">
                <Link
                  href={`/villas/${villa.id}`}
                  className="relative block w-full aspect-[4/3] overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-900"
                >
                  <Image
                    src={primaryImg}
                    alt={villa.name}
                    fill
                    sizes="(max-width: 768px) 100vw, 540px"
                    className="object-cover"
                  />
                  {album.length > 1 && (
                    <span className="absolute bottom-3 right-3 inline-flex items-center gap-2 text-xs font-medium px-2.5 py-1 bg-black/60 text-white rounded-md">
                      <Images className="w-3.5 h-3.5" strokeWidth={1.5} /> {album.length} photos
                    </span>
                  )}
                </Link>

                <div className="pt-5 space-y-3 flex-1">
                  <div className="space-y-1">
                    <h4 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{villa.name}</h4>
                    {meta && (
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        {meta.charAt(0).toUpperCase() + meta.slice(1)}
                      </p>
                    )}
                  </div>

                  <p className="text-sm text-gray-600 dark:text-gray-300 line-clamp-3 leading-relaxed max-w-[65ch]">
                    {villa.description}
                  </p>

                  {villa.inclusions && villa.inclusions.length > 0 && (
                    <ul className="pt-1 space-y-2">
                      {villa.inclusions.slice(0, 4).map((inc: string, idx: number) => (
                        <li key={idx} className="flex items-start gap-2 text-sm text-gray-600 dark:text-gray-300">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" strokeWidth={1.5} />
                          <span>{inc}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <Link
                  href={`/villas/${villa.id}`}
                  className="mt-6 inline-flex items-center gap-2 self-start text-base font-medium text-emerald-700 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
                >
                  Check dates and prices <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                </Link>
              </article>
            );
          })}
        </div>
      </div>

      {/* Location */}
      <div className="space-y-6">
        <div className="space-y-2">
          <h3 className="text-3xl font-semibold text-gray-900 dark:text-gray-100 tracking-tight">
            Where to find us
          </h3>
          <p className="text-base text-gray-600 dark:text-gray-300 text-pretty">
            {primaryVilla?.address || 'Ma-a, Davao City'}
          </p>
        </div>
        <OpenFreeMap
          latitude={Number(primaryVilla?.latitude ?? 7.0915)}
          longitude={Number(primaryVilla?.longitude ?? 125.5826)}
          zoom={Number(primaryVilla?.map_zoom ?? 16)}
          title="Joy's Events and Party Place"
          address={primaryVilla?.address || 'Ma-a, Davao City, Philippines, 8000'}
          heightClass="h-80"
        />
      </div>
    </section>
  );
}
