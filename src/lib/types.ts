// Trust szintek: 0=új, 1=alap, 2=megbízható, 3=ellenőrzött eladó, 4=partner, 5=official
export type TrustLevel = 0 | 1 | 2 | 3 | 4 | 5;

export const TRUST_LEVEL_LABELS: Record<TrustLevel, string> = {
  0: 'Új felhasználó',
  1: 'Alap felhasználó',
  2: 'Megbízható',
  3: 'Ellenőrzött eladó',
  4: 'Partner',
  5: 'Hivatalos szervezet',
};

export const TRUST_LEVEL_COLORS: Record<TrustLevel, string> = {
  0: 'text-[#6b5f52]',
  1: 'text-[#6b5f52]',
  2: 'text-[#7a1f2b]',
  3: 'text-[#7a1f2b]',
  4: 'text-[#5f1620]',
  5: 'text-[#5f1620]',
};

export interface Profile {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  /** Megye (nyilvános). Pontos cím sosem kerül a profilba. */
  location: string | null;
  /**
   * Településnév. Saját profilnál a beállított érték; nyilvános profilnál
   * csak akkor érkezik, ha a tulajdonos láthatóvá tette
   * (get_public_profile RPC). Migráció előtt hiányozhat.
   */
  settlement?: string | null;
  /** Település láthatósága; csak a saját profilban ismert. */
  settlement_visible?: boolean | null;
  phone: string | null;
  contact_email: string | null;
  is_banned: boolean;
  verified: boolean;
  is_admin: boolean;
  is_super_admin: boolean;
  role?: 'owner' | 'admin' | 'moderator' | 'user' | null;
  is_piacpro_owner?: boolean | null;
  public_badge_role?: 'owner' | 'admin' | 'moderator' | null;
  is_shop_owner: boolean;
  is_business_owner: boolean;
  is_business_approved?: boolean;
  response_speed: 'fast' | 'medium' | 'slow' | 'unknown';
  listings_today: number;
  listings_today_reset: string | null;
  level: number;
  level_title: string | null;
  badge_color: string | null;
  last_seen: string | null;
  total_sales: number;
  avg_rating: number;
  total_reviews: number;
  positive_ratio: number;
  rank_level: number;
  rank_title: string;
  is_producer_approved: boolean;
  ai_access: boolean;
  trust_level: TrustLevel;
  terms_accepted_at?: string | null;
  privacy_acknowledged_at?: string | null;
  age_confirmed_at?: string | null;
  welcome_email_queued_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Producer {
  id: string;
  user_id: string;
  name: string;
  slug: string | null;
  bio: string;
  cover_url: string | null;
  avatar_url: string | null;
  location: string;
  settlement?: string | null;
  lat: number | null;
  lng: number | null;
  is_verified: boolean;
  is_local_favorite: boolean;
  is_available_today: boolean;
  is_active?: boolean;
  rights_revoked_at?: string | null;
  categories: string[];
  contact_phone: string | null;
  contact_email: string | null;
  availability_note?: string | null;
  pickup_info?: string | null;
  avg_rating: number;
  review_count: number;
  transaction_count: number;
  created_at: string;
  profile?: Profile;
  products?: ProducerProduct[];
}

export interface ProducerProduct {
  id: string;
  producer_id: string;
  name: string;
  description: string;
  images: string[];
  price: number | null;
  unit: string;
  category_tag: string | null;
  is_available: boolean;
  is_seasonal: boolean;
  is_fresh_harvest: boolean;
  stock_note: string | null;
  stock_quantity: number | null;
  availability_note?: string | null;
  created_at: string;
}

export type ProducerOrderStatus = 'sent' | 'accepted' | 'delivered' | 'rejected';

export interface ProducerOrder {
  id: string;
  conversation_id: string;
  message_id?: string | null;
  client_request_id?: string | null;
  producer_id: string | null;
  producer_display_name?: string | null;
  buyer_id: string;
  producer_user_id: string;
  items: Array<{ product_id?: string | null; product_name?: string; name?: string; quantity: number; unit: string; price?: number | null }>;
  total: number | null;
  note: string | null;
  status: ProducerOrderStatus;
  created_at: string;
  updated_at: string;
}

export interface ProducerApplication {
  id: string;
  user_id: string;
  message: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  profile?: Profile;
}

export interface Shop {
  id: string;
  owner_id: string;
  name: string;
  slug: string;
  description: string;
  logo_url: string | null;
  banner_url: string | null;
  category: string;
  location: string;
  contact_email: string;
  contact_phone: string;
  website: string;
  is_active: boolean;
  is_verified: boolean;
  created_at: string;
  updated_at: string;
  owner?: Profile;
  products?: ShopProduct[];
  promotions?: ShopPromotion[];
  product_count?: number;
}

export interface ShopProduct {
  id: string;
  shop_id: string;
  name: string;
  description: string;
  price: number;
  compare_at_price: number | null;
  category_tag: string;
  images: string[];
  stock: number | null;
  is_active: boolean;
  is_featured: boolean;
  created_at: string;
  updated_at: string;
}

export interface ShopPromotion {
  id: string;
  shop_id: string;
  title: string;
  description: string;
  discount_percent: number | null;
  valid_until: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon: string;
  description: string;
  sort_order: number;
  parent_id: string | null;
  subcategories?: Category[];
}

export type ListingType =
  | 'regular' | 'auction' | 'job' | 'donation' | 'shop' | 'producer' | 'service'
  // Közösségi típusok (lásd src/lib/community.ts és a
  // 20261217170000_community_expansions migráció listing_type checkje).
  | 'free' | 'swap' | 'help' | 'lost' | 'event' | 'wanted';
export type ModerationStatus = 'pending' | 'active' | 'rejected' | 'hidden';

export interface Listing {
  id: string;
  seller_id: string;
  category_id: string | null;
  title: string;
  description: string;
  price: number;
  currency: string;
  condition: string;
  location: string;
  settlement?: string | null;
  lat: number | null;
  lng: number | null;
  phone?: string;
  contact_email?: string;
  has_phone?: boolean;
  has_email?: boolean;
  images: string[];
  video_url: string | null;
  negotiable: boolean;
  bumped_at: string | null;
  is_featured: boolean;
  featured_until?: string | null;
  effective_at?: string | null;
  views: number;
  status: 'active' | 'sold' | 'ended' | 'deleted';
  listing_type: ListingType;
  moderation_status: ModerationStatus;
  trust_required: number;
  delivery_options: string[];
  sold_at: string | null;
  ended_at: string | null;
  community_resolution?: 'taken' | 'swapped' | 'found' | 'resolved' | 'completed' | null;
  community_resolved_at?: string | null;
  event_starts_at?: string | null;
  event_ends_at?: string | null;
  event_place?: string | null;
  help_urgency_requested?: boolean | null;
  help_urgency_status?: 'none' | 'pending' | 'approved' | 'rejected' | null;
  created_at: string;
  updated_at: string;
  seller?: Profile;
  category?: Category;
  auction?: Auction;
  is_favorited?: boolean;
}

export interface Auction {
  id: string;
  listing_id: string;
  seller_id: string;
  starting_price: number;
  current_price: number;
  min_bid_increment: number;
  duration_hours: 1 | 6 | 24 | 48 | 72;
  ends_at: string;
  timer_started: boolean;
  timer_started_at: string | null;
  extension_count: number;
  status: 'active' | 'ended' | 'sold' | 'cancelled';
  winner_id?: string | null;
  bid_count: number;
  has_reserve?: boolean;
  reserve_met?: boolean;
  fulfillment_status?: 'not_applicable' | 'awaiting_pickup' | 'handed_over' | 'not_collected';
  ended_at?: string | null;
  created_at: string;
  updated_at: string;
  winner?: Profile;
  bids?: AuctionBid[];
}

export interface AuctionBid {
  id: string;
  auction_id: string;
  bidder_id?: string;
  amount: number;
  created_at: string;
  bidder_initial?: string;
  is_me?: boolean;
  is_leading?: boolean;
  is_auto?: boolean;
  bidder?: Profile;
}

export interface AuctionState {
  auction_id: string;
  my_max: number | null;
  is_leading: boolean;
  has_reserve: boolean;
  reserve_met: boolean;
  reserve_price: number | null;
  fulfillment_status: 'not_applicable' | 'awaiting_pickup' | 'handed_over' | 'not_collected';
  winner_id: string | null;
  winner_name: string | null;
  is_winner: boolean;
  can_review: boolean;
  my_review: { score: number; comment: string } | null;
}

export interface SellerBadge {
  id: string;
  seller_id: string;
  badge_type: 'reliable' | 'neutral' | 'low_reliability';
  total_ratings: number;
  avg_score: number;
  total_sales: number;
  updated_at: string;
}

export interface ListingRating {
  id: string;
  listing_id: string;
  rater_id: string;
  rated_id: string;
  score: number;
  comment: string;
  created_at: string;
  rater?: Profile;
}

export interface Favorite {
  id: string;
  user_id: string;
  listing_id: string;
  created_at: string;
}

export interface Transaction {
  id: string;
  listing_id: string;
  seller_id: string;
  buyer_id: string;
  conversation_id: string | null;
  status: 'chat_started' | 'deal_pending' | 'completed' | 'cancelled';
  sold_to_buyer_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListingReview {
  id: string;
  transaction_id: string | null;
  listing_id: string | null;
  reviewer_id: string;
  reviewed_id: string;
  score: number;
  comment: string;
  recommended: boolean;
  created_at: string;
  reviewer?: Profile;
  listing?: Listing;
}

export interface Conversation {
  id: string;
  listing_id: string | null;
  shop_product_id: string | null;
  context_key: string | null;
  buyer_id: string;
  seller_id: string;
  last_message_at: string;
  transaction_id: string | null;
  sold_status: 'sold' | 'pending' | null;
  created_at: string;
  listing?: Listing;
  shop_product?: ShopProduct;
  buyer?: Profile;
  seller?: Profile;
  last_message?: Message;
  unread_count?: number;
  /** Összes üzenet a szálban; 0 = üres szál, listában rejtve. */
  message_count?: number;
  /** Állás/termelő/vállalkozás neve a szándék üzenetek személyre szabásához. */
  context_title?: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  image_url?: string | null;
  attachment_path?: string | null;
  attachment_name?: string | null;
  attachment_size?: number | null;
  edited_at?: string | null;
  deleted_at?: string | null;
  is_read: boolean;
  seen_at: string | null;
  created_at: string;
  sender?: Profile;
}

export interface Job {
  id: string;
  poster_id: string;
  title: string;
  company: string;
  description: string;
  category: string;
  type: string;
  location: string;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  contact_email: string;
  contact_phone: string;
  logo_url: string | null;
  cover_url?: string | null;
  remote: boolean;
  status: 'active' | 'closed' | 'deleted' | 'expired';
  moderation_status?: 'pending' | 'active' | 'rejected' | 'hidden';
  poster_trust_level?: number;
  shift?: string | null;
  work_hours?: string | null;
  suitable_for_student?: boolean | null;
  suitable_for_retired?: boolean | null;
  applications_count?: number;
  successful_applicants_count?: number;
  job_rating_avg?: number;
  job_rating_count?: number;
  expires_at: string;
  created_at: string;
  updated_at: string;
  poster?: Profile;
}

export interface JobApplication {
  id: string;
  job_id: string;
  applicant_id: string;
  employer_id: string;
  message: string;
  status: 'applied' | 'viewed' | 'replied' | 'accepted' | 'rejected' | 'withdrawn';
  viewed_at?: string | null;
  replied_at?: string | null;
  created_at: string;
  updated_at: string;
  applicant?: Profile;
}

export interface JobReview {
  id: string;
  job_id: string;
  reviewer_id: string;
  employer_id: string;
  rating: number;
  comment: string;
  created_at: string;
  reviewer?: Profile;
}

export interface JobSeekerAd {
  id: string;
  user_id: string;
  title: string;
  description: string;
  category: string;
  type: string;
  location: string;
  remote: boolean;
  expected_salary_min: number | null;
  expected_salary_max: number | null;
  salary_currency: string;
  contact_email?: string;
  contact_phone?: string;
  experience: string;
  photo_url?: string | null;
  cover_url?: string | null;
  shift?: string | null;
  work_hours?: string | null;
  suitable_for_student?: boolean | null;
  suitable_for_retired?: boolean | null;
  skill_tags?: string[] | null;
  languages?: string[] | null;
  certificates?: string[] | null;
  has_driving_licence?: boolean | null;
  has_own_car?: boolean | null;
  available_immediately?: boolean | null;
  available_from?: string | null;
  travel_radius_km?: number | null;
  preferred_settlements?: string[] | null;
  found_job_at?: string | null;
  status: 'active' | 'deleted' | 'expired' | 'found_job';
  moderation_status?: 'pending' | 'active' | 'rejected' | 'hidden';
  expires_at: string;
  created_at: string;
  updated_at: string;
  user?: Profile;
}

export interface Donation {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  category: 'gyerek' | 'allatvédelem' | 'raszorulok' | 'kozossegi' | 'egeszseg' | 'katasztrofa' | 'oktatás' | 'sport' | 'vallasi' | 'kornyezet' | 'egyeb';
  goal_amount: number;
  current_amount: number;
  escrow_amount: number;
  images: string[];
  location: string;
  is_verified: boolean;
  status: 'active' | 'ended' | 'cancelled';
  moderation_status: ModerationStatus;
  ends_at: string | null;
  created_at: string;
  updated_at: string;
  creator?: Profile;
  contributions?: DonationContribution[];
}

export interface DonationContribution {
  id: string;
  donation_id: string;
  donor_id: string | null;
  amount: number;
  message: string;
  is_anonymous: boolean;
  created_at: string;
  donor?: Profile;
}

export type OfferType = 'item' | 'service';
export type OfferStatus = 'active' | 'pending' | 'claimed' | 'fulfilled';

export type OfferCategory =
  | 'gyerek' | 'allatvédelem' | 'raszorulok' | 'kozossegi'
  | 'egeszseg' | 'katasztrofa' | 'oktatás' | 'sport' | 'vallasi' | 'kornyezet'
  | 'ruha' | 'elelmiszer' | 'butor' | 'jatekok' | 'felszereles'
  | 'fuvar' | 'rendezvenysegites' | 'szaksegitseg' | 'egyeb';

export interface SupportOffer {
  id: string;
  donation_id: string | null;
  user_id: string;
  type: OfferType;
  title: string;
  description: string;
  category: OfferCategory;
  item_type: string | null;
  service_type: string | null;
  quantity: number | null;
  location: string;
  settlement?: string | null;
  lat: number | null;
  lng: number | null;
  images: string[];
  status: OfferStatus;
  claimed_by: string | null;
  claimed_at: string | null;
  conversation_id?: string | null;
  created_at: string;
  updated_at: string;
  user?: Profile;
  claimer?: Profile;
}

// ── Local Businesses (unified producers + shops) ──────────────────────────────

export type BusinessType = 'producer' | 'craftsman' | 'shop' | 'service' | 'family' | 'specialist';

export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  producer: 'Kistermelő',
  craftsman: 'Kézműves',
  shop: 'Helyi bolt',
  service: 'Szolgáltató',
  family: 'Családi vállalkozás',
  specialist: 'Helyi szakember',
};

// Rövid magyarázat minden típushoz: a választásnál és a listán is
// ugyanez jelenik meg, hogy pl. a kerti munka ne kerüljön „Helyi bolt” alá.
export const BUSINESS_TYPE_DESCRIPTIONS: Record<BusinessType, string> = {
  producer: 'Saját termék: zöldség, gyümölcs, méz, tejtermék, házi készítmény. Termelői jog külön kérhető.',
  craftsman: 'Kézzel készített termékek, egyedi alkotások, ékszerek.',
  shop: 'Csak ha saját üzleted/bolthelyiséged van, ahol vásárolni lehet. Szolgáltatásra nem ez való.',
  service: 'Helyben végzett szolgáltatás: kerti munka, takarítás, javítás, költöztetés, marketing.',
  family: 'Családi kisvállalkozás többféle tevékenységgel, önfoglalkoztató.',
  specialist: 'Szakember: villanyszerelő, vízvezetékszerelő, kertész, orvos, ügyvéd, oktató.',
};

export const BUSINESS_TYPE_ICONS: Record<BusinessType, string> = {
  producer: 'sprout',
  craftsman: 'scissors',
  shop: 'store',
  service: 'briefcase',
  family: 'home',
  specialist: 'user-check',
};

export interface BusinessService { name: string; description: string; price: number | null; price_note: string; }
export interface BusinessReference { title: string; description: string; image_url: string; year: string; }
export interface BusinessReview { id: string; business_id: string; reviewer_id: string; rating: number; comment: string; created_at: string; reviewer?: Profile; }

export interface LocalBusiness {
  id: string;
  owner_id: string;
  name: string;
  slug: string | null;
  tagline: string;
  description: string;
  business_type: BusinessType;
  logo_url: string | null;
  cover_url: string | null;
  location: string;
  settlement?: string | null;
  lat: number | null;
  lng: number | null;
  categories: string[];
  contact_phone: string;
  contact_email: string;
  website: string;
  is_active: boolean;
  is_verified: boolean;
  is_local_favorite: boolean;
  is_available_today: boolean;
  avg_rating: number;
  review_count: number;
  is_approved?: boolean;
  opening_hours?: Record<string,string>;
  service_area?: string | null;
  availability_note?: string | null;
  services?: BusinessService[];
  reference_gallery?: BusinessReference[];
  created_at: string;
  updated_at: string;
  owner?: Profile;
  items?: LocalBusinessItem[];
}

export interface LocalBusinessItem {
  id: string;
  business_id: string;
  name: string;
  description: string;
  images: string[];
  price: number | null;
  compare_at_price: number | null;
  unit: string;
  category_tag: string;
  is_available: boolean;
  is_featured: boolean;
  is_seasonal: boolean;
  is_fresh: boolean;
  stock_quantity: number | null;
  stock_note: string;
  created_at: string;
  updated_at: string;
}

export interface LocalBusinessApplication {
  id: string;
  user_id: string;
  business_type: BusinessType;
  message: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  applicant?: Profile;
}

export interface Report {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  reported_listing_id: string | null;
  reason: 'spam' | 'scam' | 'inappropriate' | 'duplicate' | 'offensive' | 'other';
  description: string;
  status: 'pending' | 'reviewed' | 'resolved' | 'dismissed';
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  reporter?: Profile;
  reported_user?: Profile;
  reported_listing?: Listing;
}

// ── Community Forum ────────────────────────────────────────────────────────────

export type ReactionType = 'like' | 'heart' | 'laugh' | 'helpful';
export type BugReportType = 'bug' | 'suggestion' | 'improvement' | 'question';
export type BugReportStatus = 'open' | 'in_progress' | 'resolved' | 'closed' | 'duplicate';
export type BugReportPriority = 'low' | 'medium' | 'high' | 'critical';

export interface ForumCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  sort_order: number;
  is_bug_tracker: boolean;
  thread_count: number;
  created_at: string;
}

export interface ForumThread {
  id: string;
  category_id: string;
  author_id: string;
  title: string;
  slug: string;
  content: string;
  is_pinned: boolean;
  is_locked: boolean;
  is_solved: boolean;
  view_count: number;
  reply_count: number;
  reaction_count: number;
  last_reply_at: string | null;
  last_reply_by: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  author?: Profile;
  category?: ForumCategory;
}

export interface ForumReply {
  id: string;
  thread_id: string;
  author_id: string;
  parent_reply_id: string | null;
  content: string;
  is_edited: boolean;
  is_solution: boolean;
  reaction_count: number;
  created_at: string;
  updated_at: string;
  author?: Profile;
  reactions?: ForumReaction[];
}

export interface ForumReaction {
  id: string;
  user_id: string;
  thread_id: string | null;
  reply_id: string | null;
  reaction_type: ReactionType;
  created_at: string;
}

export interface BugReport {
  id: string;
  reporter_id: string;
  type: BugReportType;
  title: string;
  description: string;
  steps_to_reproduce: string;
  status: BugReportStatus;
  priority: BugReportPriority;
  admin_note: string;
  created_at: string;
  updated_at: string;
  reporter?: Profile;
}
