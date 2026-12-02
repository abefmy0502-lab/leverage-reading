import fs from 'fs';
const S=process.argv[2];
const inner=f=>fs.readFileSync('public/brand/'+f,'utf8').replace(/^<svg[^>]*>/,'').replace(/<\/svg>\s*$/,'').replace(/id="[^"]*"/g,'');
const body={light:inner('orime-mark.svg'),dark:inner('orime-mark-dark.svg')};
const C={light:{ink:'#3b2213',limb:'#663a21',paper:'#fcf8ef',page:'#ffffff',glow:'#f3e2c7',bg:'#fcf8ef',text:'#3b2213',sub:'#7a6656'},
         dark:{ink:'#1e130c',limb:'#c98a5c',paper:'#2a211b',page:'#efe6da',glow:'#5a4232',bg:'#1c1612',text:'#efe6da',sub:'#b5a594'}};
const eyes={
 dot:c=>`<circle cx="652" cy="352" r="15" fill="${c.ink}"/><circle cx="728" cy="322" r="15" fill="${c.ink}"/>`,
 read:c=>`<path d="M636 350 q16 14 32 0 M712 320 q16 14 32 0" stroke="${c.ink}" stroke-width="9" stroke-linecap="round" fill="none"/>`,
 think:c=>`<circle cx="660" cy="340" r="15" fill="${c.ink}"/><circle cx="736" cy="310" r="15" fill="${c.ink}"/>`,
 found:c=>`<path d="M636 356 q16 -16 32 0 M712 326 q16 -16 32 0" stroke="${c.ink}" stroke-width="9" stroke-linecap="round" fill="none"/>`,
};
const limbs=c=>`<g stroke="${c.limb}" stroke-width="16" stroke-linecap="round" fill="none"><path d="M690 728 l-6 46"/><path d="M850 712 l8 48"/></g>`;
const arms={
 none:c=>`<g stroke="${c.limb}" stroke-width="16" stroke-linecap="round" fill="none"><path d="M430 470 q-40 30 -36 80"/><path d="M1110 420 q42 22 40 72"/></g>`,
 book:c=>``,
 bookFront:c=>`<g stroke="${c.limb}" stroke-width="16" stroke-linecap="round" fill="none"><path d="M600 700 q20 40 60 50"/><path d="M960 680 q-10 50 -60 70"/></g>
   <g transform="translate(780 770) scale(1.25)"><path d="M-130 -10 q65 -30 130 0 q65 -30 130 0 v80 q-65 -30 -130 0 q-65 -30 -130 0z" fill="${c.page}" stroke="${c.limb}" stroke-width="10" stroke-linejoin="round"/><path d="M0 -10 v80" stroke="${c.limb}" stroke-width="8"/></g>`,
 chin:c=>`<g stroke="${c.limb}" stroke-width="16" stroke-linecap="round" fill="none"><path d="M430 470 q-40 30 -36 80"/><path d="M1110 420 q30 -60 -10 -120"/></g>`,
 up:c=>`<g stroke="${c.limb}" stroke-width="16" stroke-linecap="round" fill="none"><path d="M440 420 q-50 -40 -40 -110"/><path d="M1100 330 q50 -40 40 -110"/></g>`,
};
const glow=(c)=>`<path d="M772 380 L930 500 L772 612 L612 490 Z" fill="${c.glow}"/>`;
const poses=[['ふだん','dot','none',false],['読んでいる','read','book',false],['考えている','think','chin',false],['答えが生まれた','found','up',true]];
const fig=(m,[name,e,a,g],w)=>{const c=C[m];return `<figure style="margin:0;text-align:center"><svg width="${w}" viewBox="360 180 820 700">${g?glow(c):''}${limbs(c)}${arms[a](c)}${body[m]}${eyes[e](c)}${a==='book'?arms.bookFront(c):''}</svg><figcaption style="font:14px/1.4 sans-serif;color:${c.sub}">${name}</figcaption></figure>`};
const row=m=>{const c=C[m];return `<section style="background:${c.bg};padding:24px 24px 16px"><div style="font:600 16px sans-serif;color:${c.text};margin-bottom:8px">${m==='light'?'明るい地':'暗い地'}</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">${poses.map(p=>fig(m,p,200)).join('')}</div>
<div style="display:flex;gap:16px;align-items:end;margin-top:12px;font:13px sans-serif;color:${c.sub}">小さく：${[96,48,32].map(w=>fig(m,poses[0],w).replace(/<figcaption.*<\/figcaption>/,'')).join('')}<span>96 / 48 / 32px</span></div></section>`};
fs.writeFileSync(S+'/sheet.html',`<!doctype html><meta charset="utf-8"><body style="margin:0;width:900px">${row('light')}${row('dark')}</body>`);
