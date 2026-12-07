import { useCallback, useEffect, useState } from 'react';
import { loadBundledPacks } from '../content/bundled';
import type { LoadedContent } from '../content/loader';
import { appStatus, getProfile, updateProfile, type AppStatus, type Profile, type ProfilePatch } from './lib/backend';
import { ContentErrors } from './components/ContentErrors';
import { HomeScreen } from './screens/HomeScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SourcesScreen } from './screens/SourcesScreen';

type Screen = 'home' | 'settings' | 'sources';

const NAV: { id: Screen; label: string }[] = [
  { id: 'home', label: 'Ladders' },
  { id: 'settings', label: 'Settings' },
  { id: 'sources', label: 'Sources' },
];

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [content, setContent] = useState<LoadedContent | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadBundledPacks().then(setContent, (e: unknown) => setError(String(e)));
    appStatus().then(setStatus, (e: unknown) => setError(String(e)));
    getProfile().then(setProfile, (e: unknown) => setError(String(e)));
  }, []);

  const save = useCallback(async (patch: ProfilePatch) => {
    try {
      setProfile(await updateProfile(patch));
    } catch (e) {
      setError(String(e));
    }
  }, []);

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
            onClick={() => setScreen(n.id)}
            aria-current={screen === n.id ? 'page' : undefined}
            className={`rounded-md px-3 py-2 text-left text-sm ${
              screen === n.id ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'hover:bg-stone-100 dark:hover:bg-stone-800'
            }`}
          >
            {n.label}
          </button>
        ))}
        <p className="mt-auto px-2 text-xs text-stone-500">Offline · nothing leaves this computer</p>
      </nav>

      <main className="flex-1 overflow-auto p-8">
        {error && (
          <div role="alert" className="mb-6 rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            {error}
          </div>
        )}
        {status?.dbError && (
          <div role="alert" className="mb-6 rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            <p className="font-semibold">Your progress database could not be opened. Nothing was changed.</p>
            <p className="mt-1">{status.dbError}</p>
          </div>
        )}
        {content && content.errors.length > 0 && <ContentErrors errors={content.errors} />}

        {screen === 'home' && <HomeScreen content={content} profile={profile} />}
        {screen === 'settings' && <SettingsScreen profile={profile} status={status} onSave={save} />}
        {screen === 'sources' && <SourcesScreen />}
      </main>
    </div>
  );
}
