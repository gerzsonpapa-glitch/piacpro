import fs from 'node:fs';const s=fs.readFileSync('src/pages/SearchPage.tsx','utf8');let p=0,f=0;const c=(n,v)=>{console.log((v?'PASS ':'FAIL ')+n);v?p++:f++};
c('kompakt fejléc',s.includes('compact')&&s.includes('Vegyél és adj el a közeledben'));
c('mobil szűrők összecsukva',s.includes("${showFilters ? 'flex' : 'hidden'}")&&s.includes('sm:flex'));
c('funkciók maradnak',s.includes('CategoryPicker')&&s.includes('MapSearch')&&s.includes('Keresés mentése'));
c('kisebb térköz',s.includes('space-y-3 sm:space-y-5'));
console.log(`${p} PASS ${f} FAIL`);process.exit(f?1:0);
