import { useState } from 'react';
import type { PlacedTrack } from '../content/schema';
import { ContentErrors } from './components/ContentErrors';
import { useAppData } from './lib/appData';
import { GateTestScreen } from './screens/GateTestScreen';
import { HomeScreen } from './screens/HomeScreen';
import { PlacementScreen } from './screens/PlacementScreen';
import { ReportScreen } from './screens/ReportScreen';
import { SessionScreen } from './screens/SessionScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SourcesScreen } from './screens/SourcesScreen';
import { ToughItemsScreen } from './screens/ToughItemsScreen';

type Screen = { id: 'today' } | { id: 'tough' } | { id: 'home' } | { id: 'placement' } | { id: 'report' } | { id: 'settings' } | { id: 'sources' } | { id: 'gate'; track: PlacedTrack; testId: string };

const NAV: { id: Screen['id']; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'home', label: 'Ladders' },
  { id: 'tough', label: 'Tough items' },
  { id: 'placement', label: 'Placement' },
  { id: 'report', label: 'Report' },
  { id: 'settings', label: 'Settings' },
  { id: 'sources', label: 'Sources' },
];

export function App() {
  const [screen, setScreen] = useState<Screen>({ id: 'home' });
  const { data, error, actions } = useAppData();
  // A new session plan each time Today is opened.
  const [sessionKey, setSessionKey] = useState(0);
  const go = (id: Screen['id']) => {
    if (id === 'today') setSessionKey((k) => k + 1);
    setScreen({ id } as Screen);
  };

  return (
    <div className="flex min-h-screen">
      <nav aria-label="Main" className="flex w-52 shrink-0 flex-col gap-1 border-r border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
        <div className="mb-6 flex items-center gap-2 px-2">
          <span aria-hidden className="inline-block size-3 rounded-full bg-hinomaru" />
          <span className="font-semibold">Nihongo Ladder</span>
        </div>
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => go(n.id)}
            aria-current={screen.id === n.id ? 'page' : undefined}
            className={`rounded-md px-3 py-2 text-left text-sm ${
              screen.id === n.id ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            {n.label}
          </button>
        ))}
        <p className="mt-auto px-2 text-xs text-stone-500">Offline · nothing leaves this computer</p>
      </nav>

      <main className="flex-1 overflow-auto p-8">
        {error && (
          <div role="alert" className="mb-6 flex justify-between gap-4 rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <span>{error}</span>
            <button type="button" onClick={actions.dismissError} className="underline">
              Dismiss
            </button>
          </div>
        )}
        {data?.status.dbError && (
          <div role="alert" className="mb-6 rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <p className="font-semibold">Your progress database could not be opened. Nothing was changed.</p>
            <p className="mt-1">{data.status.dbError}</p>
          </div>
        )}
        {data && [...data.content.errors, ...data.bankErrors].length > 0 && <ContentErrors errors={[...data.content.errors, ...data.bankErrors]} />}

        {!data ? (
          <p className="text-stone-500">Loading…</p>
        ) : screen.id === 'today' ? (
          <SessionScreen key={sessionKey} data={data} actions={actions} onExit={() => go('home')} />
        ) : screen.id === 'tough' ? (
          <ToughItemsScreen data={data} actions={actions} />
        ) : screen.id === 'home' ? (
          <HomeScreen data={data} actions={actions} onPlace={() => go('placement')} onToday={() => go('today')} onGate={(track, testId) => setScreen({ id: 'gate', track, testId })} />
        ) : screen.id === 'placement' ? (
          <PlacementScreen data={data} actions={actions} onDone={() => go('home')} />
        ) : screen.id === 'gate' ? (
          <GateTestScreen data={data} actions={actions} track={screen.track} testId={screen.testId} onDone={() => go('home')} />
        ) : screen.id === 'report' ? (
          <ReportScreen data={data} />
        ) : screen.id === 'settings' ? (
          <SettingsScreen profile={data.profile} status={data.status} onSave={(p) => void actions.saveProfile(p)} />
        ) : (
          <SourcesScreen />
        )}
      </main>
    </div>
  );
}
