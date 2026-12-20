/**
 * Explicit oszloplisták a vendégként is elérhető listaoldalakhoz.
 *
 * A `select('*')` két okból veszélyes ezen a felületen:
 * - ha egy oszlop SELECT-jogát később visszavonjuk (kapcsolati adatok),
 *   az egész lista jogosultsági hibával elhasal;
 * - felesleges/szenzitív mezőket is letölt a böngészőbe.
 *
 * Állásoknál a kapcsolati mezőket csak bejelentkezett felhasználónak
 * kérjük le; vendég listában és főoldali blokkban nincsenek benne.
 * A moderation/trust oszlopok külön kapcsolhatók, mert régebbi sémában
 * hiányozhatnak: ilyenkor a hívó moderációs szűrő nélkül újrapróbálkozik,
 * és az oszloplistából is kimaradnak.
 */

export const CATEGORY_COLUMNS = 'id,name,slug,icon,description,sort_order,parent_id';

export const HOME_JOB_COLUMNS =
  'id,title,company,location,remote,salary_min,salary_max,salary_currency,status,moderation_status,expires_at,created_at';

export const HOME_PRODUCER_COLUMNS = 'id,name,location,bio,is_verified,avg_rating,review_count,is_active';

const JOB_BASE_COLUMNS =
  'id,poster_id,title,company,description,category,type,location,salary_min,salary_max,salary_currency,logo_url,remote,status,expires_at,created_at,updated_at';

const SEEKER_BASE_COLUMNS =
  'id,user_id,title,description,category,type,location,remote,expected_salary_min,expected_salary_max,salary_currency,experience,status,expires_at,created_at,updated_at';

export function jobColumns(includeContact: boolean, withModeration = true): string {
  return [
    JOB_BASE_COLUMNS,
    'applications_count,successful_applicants_count,job_rating_avg,job_rating_count',
    includeContact ? 'contact_email,contact_phone' : '',
    withModeration ? 'cover_url,moderation_status,poster_trust_level,shift,work_hours,suitable_for_student,suitable_for_retired' : '',
  ].filter(Boolean).join(',');
}

export function seekerColumns(_includeContact: boolean, withModeration = true): string {
  // Álláskeresőnél kapcsolat csak üzenetben: telefon/e-mail sosem kérünk le.
  return [
    SEEKER_BASE_COLUMNS,
    withModeration ? 'photo_url,cover_url,moderation_status,shift,work_hours,suitable_for_student,suitable_for_retired,skill_tags,languages,certificates,has_driving_licence,has_own_car,available_immediately,available_from,travel_radius_km,preferred_settlements,found_job_at' : '',
  ].filter(Boolean).join(',');
}

export const JOB_POSTER_COLUMNS = 'id,username,full_name,avatar_url,verified';
export const SEEKER_USER_COLUMNS = 'id,username,full_name,avatar_url,verified';


const PRODUCER_BASE_COLUMNS =
  'id,user_id,name,slug,bio,cover_url,avatar_url,location,lat,lng,is_verified,is_local_favorite,is_available_today,is_active,categories,availability_note,pickup_info,avg_rating,review_count,transaction_count,created_at';

export function producerColumns(includeContact: boolean): string {
  return includeContact
    ? `${PRODUCER_BASE_COLUMNS},contact_phone,contact_email`
    : PRODUCER_BASE_COLUMNS;
}

export const PRODUCER_PRODUCT_COLUMNS =
  'id,producer_id,name,description,images,price,unit,category_tag,is_available,is_seasonal,is_fresh_harvest,stock_note,stock_quantity,availability_note,created_at';

const BUSINESS_BASE_COLUMNS =
  'id,owner_id,name,slug,tagline,description,business_type,logo_url,cover_url,location,lat,lng,categories,website,is_active,is_verified,is_local_favorite,is_available_today,avg_rating,review_count,is_approved,opening_hours,services,reference_gallery,created_at,updated_at';

export function businessColumns(includeContact: boolean): string {
  return includeContact
    ? `${BUSINESS_BASE_COLUMNS},contact_phone,contact_email`
    : BUSINESS_BASE_COLUMNS;
}

export const BUSINESS_ITEM_COLUMNS =
  'id,business_id,name,description,images,price,compare_at_price,unit,category_tag,is_available,is_featured,is_seasonal,is_fresh,stock_quantity,stock_note,created_at,updated_at';

export const SELLER_BADGE_COLUMNS =
  'id,seller_id,badge_type,total_ratings,avg_score,total_sales,updated_at';
