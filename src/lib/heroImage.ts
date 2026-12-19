// Hero kép külön fájlként (public/hero-piaci.webp), nem base64-ként a
// JS chunkban: így a böngésző párhuzamosan tölti, cache-eli, és nem
// kell 100+ kB szöveget parse-olnia az oldal indulásához.
export const HERO_IMAGE = '/hero-piaci.webp';
