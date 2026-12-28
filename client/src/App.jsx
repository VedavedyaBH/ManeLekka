// App shell: signed out, the landing page (or the sign-in page); signed in, the header, organisation
// tree and the selected view.
import { useState } from 'react';
import { hasToken } from './api.js';
import { useWorkspace, VIEWS } from './hooks/useWorkspace.js';
import { Loading, Progress } from './components/Loading.jsx';
import Header from './components/Header.jsx';
import Tree from './components/Tree.jsx';
import AuthPage from './views/AuthPage.jsx';
import Landing from './views/Landing.jsx';
import Invitations from './views/Invitations.jsx';
import Guide from './views/Guide.jsx';
import Overview from './views/Overview.jsx';
import ReportView from './views/ReportView.jsx';
import Settings from './views/Settings.jsx';
import BalanceSheet from './views/BalanceSheet.jsx';
import Insights from './views/Insights.jsx';
import Rules from './views/Rules.jsx';

export default function App() {
  const [signedIn, setSignedIn] = useState(hasToken());
  // null = landing page; otherwise the auth screen to open: 'signin' | 'register' | 'forgot'
  const [signingIn, setSigningIn] = useState(location.hash === '#signin' ? 'signin' : location.hash === '#register' ? 'register' : null);
  const ws = useWorkspace(signedIn);

  if (!signedIn)
    return <><Progress />{signingIn
      ? <AuthPage start={signingIn} onDone={() => setSignedIn(true)} onBack={() => { setSigningIn(null); scrollTo(0, 0); }} />
      : <Landing onSignIn={(mode = 'signin') => { setSigningIn(mode); scrollTo(0, 0); }} />}</>;

  const { data, view } = ws;
  return <>
    <Progress />
    <Header title={data?.project} views={VIEWS.filter(v => v !== 'Balance sheet' || data?.owner || data?.hasOwn)} admin={data?.appAdmin} view={view} setView={ws.setView} me={data?.me} role={data?.role} />
    <main className="app">
      <nav><h2>Organisation</h2><Tree orgs={ws.orgs} sel={ws.sel} pick={ws.setSel} /></nav>
      <div>
        <div className="title">
          <h1>{ws.org?.name}</h1>
          {/* the month only matters where figures are shown */}
          {/* Mine / Whole house: for people who hold accounts here (owners can also see the whole house's balance sheet) */}
          {(view === 'Overview' || view === 'Report' || (view === 'Balance sheet' && data?.owner)) && data?.hasOwn && (
            <div className="segmented scope" role="group" aria-label="Whose figures">
              <button type="button" aria-pressed={ws.scope === 'mine'} onClick={() => ws.setScope('mine')}>Mine</button>
              <button type="button" aria-pressed={ws.scope !== 'mine'} onClick={() => ws.setScope('house')}>{ws.org?.type === 'group' ? 'Whole family' : 'Whole house'}</button>
            </div>
          )}
          {(view === 'Overview' || view === 'Report' || view === 'Insights') && <input type="month" aria-label="Month" value={ws.month} onChange={e => e.target.value && ws.setMonth(e.target.value)} />}
        </div>
        <p className="error">{ws.error}</p>
        {!data && !ws.loaded && !['Invitations', 'Guide'].includes(view) && <Loading label="Loading your house" home={view === 'Overview'} />}
        {/* key={ws.sel} resets the open "add entry" form when another org is selected */}
        {view === 'Overview' && data && <Overview key={ws.sel} ws={ws} />}
        {view === 'Report' && data && <ReportView ws={ws} />}
        {view === 'Balance sheet' && data && <BalanceSheet ws={ws} />}
        {view === 'Insights' && data && <Insights key={ws.sel} ws={ws} />}
        {view === 'Rules' && data && <Rules ws={ws} />}
        {view === 'Settings' && data && <Settings ws={ws} />}
        {view === 'Invitations' && <Invitations ws={ws} />}
        {view === 'Guide' && <Guide ws={ws} />}
      </div>
    </main>
  </>;
}
