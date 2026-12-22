/**
 * Nyilvánosan lekérdezhető profil-oszlopok közvetlen táblalekérdezéshez
 * (pl. hirdetés eladója joinban).
 *
 * Szándékosan NINCS benne:
 * - settlement / settlement_visible: a település csak akkor nyilvános, ha a
 *   tulajdonos bekapcsolta. Közvetlen oszlopgrant ezt nem tudná betartani,
 *   ezért a nyilvános profil a get_public_profile RPC-n keresztül érkezik,
 *   amely rejtett beállításnál null-t ad vissza településként.
 * - phone / contact_email / admin- és jogosultsági mezők.
 *
 * A location a megyét tartalmazza (nyilvános); pontos cím sosem kerül
 * a profilba.
 */
export const PUBLIC_PROFILE_COLUMNS = 'id,username,full_name,avatar_url,bio,location,verified,is_business_owner,is_producer_approved,response_speed,level,level_title,badge_color,last_seen,total_sales,avg_rating,total_reviews,positive_ratio,rank_level,rank_title,trust_level,is_piacpro_owner,public_badge_role,created_at,updated_at';
