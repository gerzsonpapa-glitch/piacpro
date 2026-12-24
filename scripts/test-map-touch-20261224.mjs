import fs from 'node:fs';
const r=fs.readFileSync('src/components/RealMap.tsx','utf8');
const m=fs.readFileSync('src/components/MapSearch.tsx','utf8');
for(const x of ['touch-none','lastTapRef','zoomAt','pinchRef','dupla koppintás']) if(!r.includes(x)) throw new Error('missing '+x);
if(m.includes('panel.scrollIntoView')) throw new Error('marker scrolls page');
console.log('map touch PASS');
