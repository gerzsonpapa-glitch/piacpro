// PiacPro kanonikus kategóriafa (2026-12-19 bővítés).
// Egy forrás: DB seed SQL, AI kategórialista és tesztek ebből származnak.
// Régi slugok (electronics, gaming, ps5, pc-hardware, bikes, cars, home,
// fashion) megmaradnak, hogy a meglévő hirdetések kategóriája ne törjön.
export interface CategoryNode { slug: string; name: string; icon: string; children?: CategoryNode[] }

export const CATEGORY_TREE: CategoryNode[] = [
  { slug: 'electronics', name: 'Elektronika', icon: 'Smartphone', children: [
    { slug: 'phones', name: 'Mobiltelefon', icon: 'Smartphone' },
    { slug: 'tablets', name: 'Tablet', icon: 'Tablet' },
    { slug: 'computers', name: 'Számítógép és laptop', icon: 'Laptop' },
    { slug: 'pc-hardware', name: 'PC alkatrész', icon: 'Cpu' },
    { slug: 'tv-audio', name: 'TV és hangtechnika', icon: 'Monitor' },
    { slug: 'photo-video', name: 'Fotó és videó', icon: 'Camera' },
    { slug: 'wearables', name: 'Okosóra és viselhető', icon: 'Watch' },
    { slug: 'electronics-accessories', name: 'Elektronikai tartozék', icon: 'Headphones' },
  ]},
  { slug: 'gaming', name: 'Játék és konzol', icon: 'Gamepad2', children: [
    { slug: 'ps5', name: 'PlayStation', icon: 'Gamepad2' },
    { slug: 'xbox', name: 'Xbox', icon: 'Gamepad2' },
    { slug: 'nintendo', name: 'Nintendo', icon: 'Gamepad2' },
    { slug: 'pc-games', name: 'PC játék', icon: 'Gamepad2' },
    { slug: 'gaming-accessories', name: 'Játékkiegészítő', icon: 'Headphones' },
  ]},
  { slug: 'home', name: 'Otthon és kert', icon: 'Home', children: [
    { slug: 'furniture', name: 'Bútor', icon: 'Armchair' },
    { slug: 'large-appliances', name: 'Nagy háztartási gép', icon: 'Refrigerator' },
    { slug: 'small-appliances', name: 'Kis háztartási gép', icon: 'Zap' },
    { slug: 'kitchen', name: 'Konyha és étkezés', icon: 'UtensilsCrossed' },
    { slug: 'home-textiles', name: 'Lakástextil és dekoráció', icon: 'Lamp' },
    { slug: 'garden', name: 'Kert és kültér', icon: 'Flower2' },
    { slug: 'tools', name: 'Szerszám és barkács', icon: 'Wrench' },
    { slug: 'building-materials', name: 'Építőanyag', icon: 'HardHat' },
    { slug: 'heating-cooling', name: 'Fűtés és klíma', icon: 'Thermometer' },
  ]},
  { slug: 'vehicles', name: 'Jármű', icon: 'Car', children: [
    { slug: 'cars', name: 'Személyautó', icon: 'Car' },
    { slug: 'motorcycles', name: 'Motor és robogó', icon: 'Bike' },
    { slug: 'bikes', name: 'Kerékpár', icon: 'Bike' },
    { slug: 'e-bikes-scooters', name: 'E-bike és roller', icon: 'Zap' },
    { slug: 'car-parts', name: 'Járműalkatrész', icon: 'Cog' },
    { slug: 'trailers-boats', name: 'Utánfutó, lakókocsi, hajó', icon: 'Ship' },
    { slug: 'commercial-vehicles', name: 'Haszonjármű', icon: 'Truck' },
  ]},
  { slug: 'fashion', name: 'Divat', icon: 'Shirt', children: [
    { slug: 'womens-clothing', name: 'Női ruházat', icon: 'Shirt' },
    { slug: 'mens-clothing', name: 'Férfi ruházat', icon: 'Shirt' },
    { slug: 'shoes', name: 'Cipő', icon: 'Footprints' },
    { slug: 'bags-accessories', name: 'Táska és kiegészítő', icon: 'ShoppingBag' },
    { slug: 'jewelry-watches', name: 'Ékszer és óra', icon: 'Gem' },
    { slug: 'beauty', name: 'Szépségápolás', icon: 'Sparkles' },
  ]},
  { slug: 'kids', name: 'Baba és gyerek', icon: 'Baby', children: [
    { slug: 'baby-equipment', name: 'Baba felszerelés', icon: 'Baby' },
    { slug: 'kids-clothing', name: 'Gyerekruha', icon: 'Shirt' },
    { slug: 'kids-toys', name: 'Gyerekjáték', icon: 'Blocks' },
    { slug: 'strollers-seats', name: 'Babakocsi és gyerekülés', icon: 'Baby' },
    { slug: 'school', name: 'Iskolai felszerelés', icon: 'Backpack' },
  ]},
  { slug: 'sport', name: 'Sport és szabadidő', icon: 'Dumbbell', children: [
    { slug: 'fitness', name: 'Fitnesz és edzőgép', icon: 'Dumbbell' },
    { slug: 'ball-sports', name: 'Labdajáték', icon: 'Volleyball' },
    { slug: 'winter-sports', name: 'Téli sport', icon: 'Snowflake' },
    { slug: 'water-sports', name: 'Vízi sport', icon: 'Waves' },
    { slug: 'camping-hiking', name: 'Kemping és túra', icon: 'Tent' },
    { slug: 'fishing-hunting', name: 'Horgászat és vadászat', icon: 'Fish' },
  ]},
  { slug: 'hobby', name: 'Hobbi és gyűjtés', icon: 'Palette', children: [
    { slug: 'books', name: 'Könyv', icon: 'BookOpen' },
    { slug: 'music-instruments', name: 'Hangszer', icon: 'Guitar' },
    { slug: 'movies-music', name: 'Film és zene', icon: 'Disc' },
    { slug: 'board-games', name: 'Társasjáték és puzzle', icon: 'Puzzle' },
    { slug: 'collectibles', name: 'Gyűjtemény és régiség', icon: 'Archive' },
    { slug: 'craft-art', name: 'Kézműves és művészet', icon: 'Palette' },
  ]},
  { slug: 'animals', name: 'Állat', icon: 'PawPrint', children: [
    { slug: 'dogs', name: 'Kutya', icon: 'Dog' },
    { slug: 'cats', name: 'Macska', icon: 'Cat' },
    { slug: 'small-animals', name: 'Kisállat', icon: 'Rabbit' },
    { slug: 'farm-animals', name: 'Haszonállat', icon: 'Beef' },
    { slug: 'pet-supplies', name: 'Állatfelszerelés és táp', icon: 'PawPrint' },
  ]},
  { slug: 'agriculture', name: 'Mezőgazdaság és termelő', icon: 'Sprout', children: [
    { slug: 'fresh-produce', name: 'Zöldség és gyümölcs', icon: 'Apple' },
    { slug: 'honey-homemade', name: 'Méz és házi készítmény', icon: 'Hexagon' },
    { slug: 'plants-seeds', name: 'Növény és vetőmag', icon: 'Sprout' },
    { slug: 'farm-machinery', name: 'Mezőgazdasági gép', icon: 'Tractor' },
    { slug: 'firewood', name: 'Tűzifa és tüzelő', icon: 'Flame' },
  ]},
  { slug: 'real-estate', name: 'Ingatlan', icon: 'Building2', children: [
    { slug: 'houses', name: 'Ház', icon: 'House' },
    { slug: 'apartments', name: 'Lakás', icon: 'Building' },
    { slug: 'land', name: 'Telek és föld', icon: 'LandPlot' },
    { slug: 'rentals', name: 'Kiadó ingatlan', icon: 'KeyRound' },
    { slug: 'garages', name: 'Garázs és tároló', icon: 'Warehouse' },
  ]},
  { slug: 'services', name: 'Szolgáltatás', icon: 'Briefcase', children: [
    { slug: 'home-services', name: 'Otthoni szolgáltatás', icon: 'Wrench' },
    { slug: 'transport-moving', name: 'Szállítás és költöztetés', icon: 'Truck' },
    { slug: 'beauty-services', name: 'Szépség és egészség', icon: 'Scissors' },
    { slug: 'education', name: 'Oktatás és korrepetálás', icon: 'GraduationCap' },
    { slug: 'it-services', name: 'IT és online szolgáltatás', icon: 'MonitorSmartphone' },
    { slug: 'events', name: 'Rendezvény és fotózás', icon: 'PartyPopper' },
  ]},
  { slug: 'health', name: 'Egészség', icon: 'HeartPulse', children: [
    { slug: 'medical-aids', name: 'Gyógyászati segédeszköz', icon: 'Accessibility' },
    { slug: 'supplements', name: 'Vitamin és étrend-kiegészítő', icon: 'Pill' },
    { slug: 'mobility', name: 'Mozgást segítő eszköz', icon: 'Accessibility' },
  ]},
  { slug: 'food-drink', name: 'Élelmiszer és ital', icon: 'UtensilsCrossed', children: [
    { slug: 'pantry', name: 'Kamra és tartós élelmiszer', icon: 'Package' },
    { slug: 'drinks', name: 'Ital', icon: 'CupSoda' },
    { slug: 'sweets', name: 'Édesség és sütemény', icon: 'CakeSlice' },
  ]},
  { slug: 'other', name: 'Egyéb', icon: 'LayoutGrid', children: [
    { slug: 'tickets', name: 'Jegy és belépő', icon: 'Ticket' },
    { slug: 'vouchers', name: 'Utalvány és ajándékkártya', icon: 'Gift' },
    { slug: 'miscellaneous', name: 'Egyéb apróság', icon: 'Package' },
  ]},
];

export const CATEGORY_PARENT_NAMES = CATEGORY_TREE.map((c) => c.name);
export const ALL_CATEGORY_NAMES = CATEGORY_TREE.flatMap((c) => [c.name, ...(c.children ?? []).map((k) => k.name)]);

// Termelői kategóriák (megosztva ProducersPage / ProducerSetupPage között)
export const PRODUCER_CATEGORIES = [
  { key: 'vegetable', label: 'Zöldség' },
  { key: 'fruit', label: 'Gyümölcs' },
  { key: 'honey', label: 'Méz' },
  { key: 'egg', label: 'Tojás' },
  { key: 'meat', label: 'Hús' },
  { key: 'dairy', label: 'Tejtermék' },
  { key: 'bio', label: 'Bio' },
  { key: 'homemade', label: 'Házi készítmény' },
  { key: 'bread', label: 'Kenyér és pékáru' },
  { key: 'jam', label: 'Lekvár és befőtt' },
  { key: 'herbs', label: 'Fűszernövény és tea' },
  { key: 'nuts', label: 'Dió és magvak' },
  { key: 'wine', label: 'Bor és ital' },
  { key: 'flowers', label: 'Virág és palánta' },
  { key: 'mushroom', label: 'Gomba' },
  { key: 'other', label: 'Egyéb termelői' },
] as const;

export function producerCategoryLabel(tag: string | null | undefined): string {
  if (!tag) return '';
  return PRODUCER_CATEGORIES.find((c) => c.key === tag)?.label ?? tag;
}
