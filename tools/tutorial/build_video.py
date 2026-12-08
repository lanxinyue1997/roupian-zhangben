import json
d = json.load(open('events.json'))
fr = sorted(d['frames'], key=lambda f: f['ts'])
start = next(e['t'] for e in d['events'] if e['type'] == 'start')
end = next(e['t'] for e in d['events'] if e['type'] == 'end')
lines = []
for i, f in enumerate(fr):
    nxt = fr[i + 1]['ts'] if i + 1 < len(fr) else end
    dur = max(0.001, nxt - f['ts'])
    lines.append("file 'frames/%s'\nduration %.4f" % (f['file'], dur))
lines.append("file 'frames/%s'" % fr[-1]['file'])
open('concat.txt', 'w').write('\n'.join(lines) + '\n')
print('total', round(end - fr[0]['ts'], 2))
