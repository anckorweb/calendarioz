import math, random
def estrella(cx,cy,r,rot=-90):
    pts=[]
    for k in range(10):
        rr = r if k%2==0 else r*0.42
        a = math.radians(rot + k*36)
        pts.append(f"{cx+rr*math.cos(a):.1f},{cy+rr*math.sin(a):.1f}")
    return "M"+" L".join(pts)+"Z"
bx,by,br = 600,600,235
stars = [(bx-70,by-95),(bx+70,by-95),(bx-70,by+45),(bx+70,by+45)]
stars = [(bx+5,by-95),(bx-95,by-5),(bx+95,by+5),(bx-5,by+100)]
sp = "".join(f'<path d="{estrella(x,y,58)}" fill="#e3261b" stroke="#a5120c" stroke-width="5" stroke-linejoin="round"/>' for x,y in stars)
random.seed(4)
hole=[]
for k in range(28):
    a=2*math.pi*k/28; rr=br+38+(random.random()*34 if k%2 else -6)
    hole.append(f"{bx+rr*math.cos(a):.0f},{by+rr*math.sin(a):.0f}")
agujero='<path d="M'+" L".join(hole)+'Z" fill="#3a2410" opacity=".85"/>'
grietas=""
for k in range(9):
    a=2*math.pi*(k+0.3)/9; r1=br+55; r2=br+90+random.random()*55
    mx=bx+(r1+r2)/2*math.cos(a+0.08); my=by+(r1+r2)/2*math.sin(a+0.08)
    grietas+=f'<path d="M{bx+r1*math.cos(a):.0f} {by+r1*math.sin(a):.0f} L{mx:.0f} {my:.0f} L{bx+r2*math.cos(a-0.03):.0f} {by+r2*math.sin(a-0.03):.0f}" stroke="#7a5a3a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none" opacity=".55"/>'
# rejilla del calendario
grid=""
for f in range(4):
    for c in range(5):
        x=170+c*112; y=420+f*112
        grid+=f'<rect x="{x}" y="{y}" width="86" height="86" rx="18" fill="#f1efe9"/>'
svg=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
 <linearGradient id="pag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#f3f1ec"/></linearGradient>
 <linearGradient id="cab" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b7cf0"/><stop offset="1" stop-color="#1c4cb5"/></linearGradient>
 <radialGradient id="bola" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#fff7cf"/><stop offset=".18" stop-color="#ffd447"/><stop offset=".6" stop-color="#ff9d0a"/><stop offset="1" stop-color="#d95b00"/></radialGradient>
 <radialGradient id="aura" cx="50%" cy="50%" r="50%"><stop offset=".55" stop-color="#ffe066" stop-opacity=".75"/><stop offset="1" stop-color="#ffe066" stop-opacity="0"/></radialGradient>
 <clipPath id="cuerpo"><rect x="100" y="130" width="824" height="794" rx="180"/></clipPath>
 <filter id="sombra" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-color="#000" flood-opacity=".28"/></filter>
</defs>
<g filter="url(#sombra)">
 <rect x="100" y="130" width="824" height="794" rx="180" fill="url(#pag)"/>
 <g clip-path="url(#cuerpo)">
  <rect x="100" y="130" width="824" height="230" fill="url(#cab)"/>
  <rect x="100" y="352" width="824" height="10" fill="#10307a" opacity=".35"/>
  {grid}
 </g>
 <rect x="100" y="130" width="824" height="794" rx="180" fill="none" stroke="#000" stroke-opacity=".08" stroke-width="4"/>
</g>
<!-- anillas -->
<g fill="#5b3a1a"><rect x="300" y="88" width="46" height="120" rx="23"/><rect x="678" y="88" width="46" height="120" rx="23"/></g>
<g fill="#fff" opacity=".9"><rect x="309" y="96" width="14" height="70" rx="7"/><rect x="687" y="96" width="14" height="70" rx="7"/></g>
<!-- bola saliendo -->
<g stroke-linecap="round" fill="none">
 <path d="M300 860 L420 760" stroke="#ff9d0a" stroke-width="22" opacity=".55"/>
 <path d="M230 760 L380 655" stroke="#ffc23d" stroke-width="16" opacity=".5"/>
 <path d="M420 930 L500 840" stroke="#ffc23d" stroke-width="14" opacity=".45"/>
</g>
<circle cx="{bx}" cy="{by}" r="{br+70}" fill="url(#aura)" opacity=".7"/>
<g filter="url(#sombra)"><circle cx="{bx}" cy="{by}" r="{br}" fill="url(#bola)"/></g>
<circle cx="{bx}" cy="{by}" r="{br}" fill="none" stroke="#b94a00" stroke-opacity=".45" stroke-width="6"/>
{sp}
<ellipse cx="{bx-120}" cy="{by-120}" rx="58" ry="30" transform="rotate(-45 {bx-120} {by-120})" fill="#fff" opacity=".75"/>
<circle cx="{bx-60}" cy="{by-170}" r="12" fill="#fff" opacity=".7"/>
</svg>'''
open('icono.svg','w').write(svg)
