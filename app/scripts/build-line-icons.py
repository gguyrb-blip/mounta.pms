"""Build public/fonts/sann-line-icons.woff2 — the emoji-as-line-icons font for
the v2 admin look (see the @font-face in app/admin/admin-v2.css).

Takes Lucide's own icon font (lucide-static, ISC licence), copies the outlines
named in MAP below onto the emoji code points the admin uses, and centres them
on the x-height so they sit in a line of text like a character. Prints the
unicode-range to paste into the @font-face after adding an emoji.

    npm pack lucide-static@0.460.0 && tar xzf lucide-static-0.460.0.tgz
    pip install fonttools brotli
    python3 scripts/build-line-icons.py package/font public/fonts/sann-line-icons.woff2
"""
import json
import math
import sys

# emoji -> Lucide icon name ('•' = a solid status dot drawn below)
MAP = {
 '⚠':'triangle-alert','⏳':'hourglass','🔑':'key-round','🤍':'heart','💡':'lightbulb','🛏':'bed-double',
 '🧹':'brush','📎':'paperclip','💬':'message-circle','✅':'circle-check','📋':'clipboard-list','✨':'sparkles',
 '🏠':'house','🔒':'lock','🛁':'bath','⚙':'settings','🎉':'party-popper','👤':'user','📄':'file-text',
 '🗑':'trash-2','📱':'smartphone','🔔':'bell','🔴':'•','🟢':'•','🟡':'•','🔵':'•','🟣':'•','🔧':'wrench',
 '⬇':'arrow-down','🏦':'landmark','📥':'inbox','👻':'ghost','🔐':'lock-keyhole','✉':'mail','🧺':'shopping-basket',
 '🚗':'car','😊':'smile','🔥':'flame','💰':'wallet','💳':'credit-card','🔍':'search','📤':'upload','📦':'package',
 '🕒':'clock-3','🚭':'cigarette-off','🐾':'paw-print','🅿':'square-parking','📧':'mail','🚪':'door-open',
 '📷':'camera','❄':'snowflake','📍':'map-pin','📅':'calendar','🌙':'moon','📊':'chart-column','🚨':'siren',
 '🧾':'receipt','🆕':'badge-plus','📶':'wifi','📺':'tv','🎲':'dices','🚫':'ban','💵':'banknote','👥':'users',
 '📸':'camera','🚶':'footprints','🌐':'globe','📝':'notebook-pen','🎟':'ticket','➕':'plus','🙏':'hand-heart',
 '👶':'baby','🏡':'house','🚧':'construction','👕':'shirt','☕':'coffee','🔗':'link','💹':'trending-up',
 '⬜':'square','🛡':'shield','⏸':'pause','🔢':'hash','📲':'smartphone','🖨':'printer','🔄':'refresh-cw',
 '🧽':'sparkles','💾':'save','📖':'book-open','🌏':'earth','⏰':'alarm-clock','✋':'hand','💸':'hand-coins',
 '📑':'files','🏨':'hotel','✈':'plane','🗂':'folder-open','✍':'signature','⛶':'maximize','🎧':'headphones',
 '🚿':'shower-head','🚻':'users','🧊':'snowflake','🪑':'armchair','👔':'shirt','🔌':'plug','🪟':'app-window',
 '🌤':'cloud-sun','🫖':'coffee','💨':'wind',
}

from fontTools.ttLib import TTFont
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.pens.transformPen import TransformPen

src = TTFont(sys.argv[1] + '/lucide.ttf')
gs = src.getGlyphSet(); cmap = src.getBestCmap()
info = json.load(open(sys.argv[1] + '/info.json'))
pua = {name: int(v['encodedCode'].strip('\\'), 16) for name, v in info.items()}

S, CY = 0.9, 330            # scale, and where the icon's centre lands (≈ mid x-height)
tf = (S, 0, 0, S, 500 - 500 * S, CY - 500 * S)

order = ['.notdef', 'vs16', 'dot']
glyphs, adv, cm = {}, {}, {}
p = TTGlyphPen(None); glyphs['.notdef'] = p.glyph(); adv['.notdef'] = (1000, 0)
p = TTGlyphPen(None); glyphs['vs16'] = p.glyph(); adv['vs16'] = (0, 0)      # U+FE0F: nothing, no width
# A solid status dot, 0.42em across, centred like the icons.
p = TTGlyphPen(None); r = 210; n = 16
pts = [(500 + r * math.cos(2 * math.pi * i / n), CY + r * math.sin(2 * math.pi * i / n)) for i in range(n)][::-1]
p.moveTo(pts[0]); [p.lineTo(q) for q in pts[1:]]; p.closePath()
glyphs['dot'] = p.glyph(); adv['dot'] = (1000, 0)
cm[0xFE0F] = 'vs16'

for emo, name in MAP.items():
    cp = ord(emo)
    if name == '•':
        cm[cp] = 'dot'; continue
    gname = 'i_' + name.replace('-', '_')
    if gname not in glyphs:
        pen = TTGlyphPen(None)
        gs[cmap[pua[name]]].draw(TransformPen(pen, tf))
        glyphs[gname] = pen.glyph(); adv[gname] = (1000, 0); order.append(gname)
    cm[cp] = gname

fb = FontBuilder(1000, isTTF=True)
fb.setupGlyphOrder(order)
fb.setupCharacterMap(cm)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(adv)
fb.setupHorizontalHeader(ascent=900, descent=-250)
fb.setupNameTable({'familyName': 'SANN Line Icons', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=900, sTypoDescender=-250, usWinAscent=900, usWinDescent=250)
fb.setupPost()
fb.font.flavor = 'woff2'
fb.save(sys.argv[2])
cps = sorted(cm)
print(len(order), 'glyphs;', len(cps), 'codepoints')
# unicode-range string
print(','.join('U+%X' % c for c in cps))
