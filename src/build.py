# Builds the single page app/index.html from src/page.html, src/engine.js, src/ui.js and src/presets.js
import pathlib
d = pathlib.Path(__file__).parent
page = (d / 'page.html').read_text()
page = page.replace('/*ENGINE*/', (d / 'engine.js').read_text()).replace('/*UI*/', (d / 'ui.js').read_text().replace('/*PRESETS*/', (d / 'presets.js').read_text()))
(d.parent / 'app' / 'index.html').write_text(page)
print('app/index.html :', len(page), 'octets')
