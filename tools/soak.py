#!/usr/bin/env python3
"""Run the native Modern Overview soak (tools/soak.js) in the running Cinnamon.

    python3 tools/soak.py [--rounds 120] [--checkpoint 10] [--out soak.json]
    python3 tools/soak.py --stop

Drives Overview for real on the session it runs in: do not use the desktop
while it runs (about 15 s per round). Exits 1 when an error was caught, a
round ended with a modal grab held, or Overview actors grew after warm-up.
While it runs it holds a session idle inhibitor, so the screen does not lock
behind the soak; the inhibitor ends with this process. Nothing is changed in
the session settings.
"""
import argparse, json, os, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.expanduser('~/.cache/cmo-soak.json')


def evaluate(code):
    # A JSON string is also a valid GVariant string literal, so backslashes survive.
    result = subprocess.run(['gdbus', 'call', '--session', '--dest', 'org.Cinnamon', '--object-path', '/org/Cinnamon',
                             '--method', 'org.Cinnamon.Eval', json.dumps(code)], capture_output=True, text=True)
    if result.returncode != 0:
        sys.exit('Eval failed: ' + result.stderr.strip())
    return result.stdout.strip()


def inhibit_idle():
    """Hold an idle inhibitor for the life of this process (cinnamon-session)."""
    try:
        from gi.repository import Gio, GLib
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        bus.call_sync('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager', 'Inhibit',
                      GLib.Variant('(susu)', ('modern-overview-soak', 0, 'Modern Overview soak test', 8)),
                      None, Gio.DBusCallFlags.NONE, -1, None)
        return bus
    except Exception as error:  # the soak still runs; a lock will show up as modal grabs
        print('idle inhibitor unavailable: %s' % error)
        return None


def summarize(state):
    rows = state['checkpoints']
    print('%6s %8s %8s %10s %10s %6s %6s' % ('round', 'seconds', 'RSS MiB', 'overview', 'stage', 'modal', 'errors'))
    for row in rows:
        print('%6d %8.1f %8.1f %10d %10d %6d %6d' % (row['round'], row['seconds'], row['rssMiB'] or 0,
              row['overviewActors'], row['stageActors'], row['modalCount'], row['errors']))
    problems = []
    if state['errors']:
        problems.append('%d errors, first: %s' % (len(state['errors']), state['errors'][0]))
    if state.get('modalBaseline'):
        print('note: Main.modalCount was %d at the start (screen locked?)' % state['modalBaseline'])
    if state['modalLeaks']:
        problems.append('%d rounds ended with a different modal grab count' % state['modalLeaks'])
    warm = [row for row in rows if row['round'] >= rows[min(1, len(rows) - 1)]['round']]
    if len(warm) >= 3:
        counts = [row['overviewActors'] for row in warm]
        # Caches (result rows, menus) may still fill in the first checkpoints: a leak goes on after them.
        late = counts[len(counts) // 2:]
        if all(b >= a for a, b in zip(late, late[1:])) and late[-1] > late[0]:
            problems.append('Overview actors keep growing: %s' % counts)
        rss = [row['rssMiB'] for row in warm if row['rssMiB']]
        if len(rss) >= 3:
            print('RSS after warm-up: %.1f -> %.1f MiB (min %.1f, max %.1f)' % (rss[0], rss[-1], min(rss), max(rss)))
    return problems


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--rounds', type=int, default=120)
    parser.add_argument('--checkpoint', type=int, default=10)
    parser.add_argument('--open', type=int, default=800, help='ms to wait after opening')
    parser.add_argument('--close', type=int, default=1500, help='ms to wait after closing')
    parser.add_argument('--settle', type=int, default=3000, help='ms before each checkpoint')
    parser.add_argument('--out', help='copy the final state here')
    parser.add_argument('--stop', action='store_true')
    args = parser.parse_args()
    if args.stop:
        print(evaluate('globalThis.__cmoSoak && (globalThis.__cmoSoak.stop = true)'))
        return
    options = {k: getattr(args, k) for k in ('rounds', 'checkpoint', 'open', 'close', 'settle')}
    code = open(os.path.join(HERE, 'soak.js')).read().replace('__SOAK_OPTIONS__', json.dumps(options))
    if os.path.exists(STATE):
        os.remove(STATE)
    inhibitor = inhibit_idle()
    print(evaluate(code))
    while True:
        time.sleep(10)
        try:
            state = json.load(open(STATE))
        except (OSError, ValueError):
            continue
        print('round %d/%d, %d errors' % (state['round'], state['rounds'], len(state['errors'])), flush=True)
        if state.get('finished'):
            break
    if args.out:
        json.dump(state, open(args.out, 'w'), indent=1)
    problems = summarize(state)
    for problem in problems:
        print('PROBLEM: ' + problem)
    sys.exit(1 if problems or state['finished'] != 'done' else 0)


if __name__ == '__main__':
    main()
