import json, sys
for path in sys.argv[1:]:
  for l in open(path):
    r=json.loads(l)
    if r['pseudonymise']=='written' and not r.get('findings'): continue
    print(r['set'], r['stem'], 'v%d'%r['value'], r['kind'], r['text'], 'redact=',r['redact'], 'ps=',r['pseudonymise'], 'tilt',r['tilt'], 'gaps',r['gaps'])
    print('  first', r.get('firstRule'), 'rules', r.get('rules'))
    for st in r.get('stretches',[]):
      print('  stretch', st['standIn'], 'written', st['written'], 'room', st['room'], 'box', st['boxLength'], 'size', st['size'], 'quad', st['quad'])
      print('    letters', [(g['c'], g['s'], g['t'], g['margin']) for g in st['letters']])
    for f in r.get('findings',[]):
      print('  F', f['stretch'], f['clause'], repr(f['c']), 'own', f['ownLetter'], 'of', f['letterOfStandIn'], 'layer', f['ofLayer'], 'was', f['wasThere'], 'cm', f['centreMargin'], 'bd', f['bodyDepth'], 'lb', f['lineBox'], f['lineBoxCentreMargin'], f['lineBoxBodyDepth'], 'box', f['box'])
    print('  other', r.get('otherGlyphs'))
