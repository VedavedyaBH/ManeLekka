// App shell: shows the sign-in page, or the header, organisation tree and the selected view.
import { useState } from 'react';
import { hasToken } from './api.js';
import { useWorkspace } from './hooks/useWorkspace.js';
import Header from './components/Header.jsx';
import Tree from './components/Tree.jsx';
import AuthPage from './views/AuthPage.jsx';
import Overview from './views/Overview.jsx';
import ReportView from './views/ReportView.jsx';
import Settings from './views/Settings.jsx';

export default function App() {
  const [signedIn, setSignedIn] = useState(hasToken());
  const ws = useWorkspace(signedIn);

  if (!signedIn) return <AuthPage onDone={() => setSignedIn(true)} />;

  const { data, view } = ws;
  return <>
    <Header title={data?.project} view={view} setView={ws.setView} me={data?.me} role={data?.role} />
    <main className="app">
      <nav><h2>Organisation</h2><Tree orgs={ws.orgs} sel={ws.sel} pick={ws.setSel} /></nav>
      <div>
        <div className="title">
          <h1>{ws.org?.name}</h1>
          <input type="month" aria-label="Month" value={ws.month} onChange={e => e.target.value && ws.setMonth(e.target.value)} />
        </div>
        <p className="error">{ws.error}</p>
        {/* key={ws.sel} resets the open "add entry" form when another org is selected */}
        {view === 'Overview' && data && <Overview key={ws.sel} ws={ws} />}
        {view === 'Report' && <ReportView ws={ws} />}
        {view === 'Settings' && data && <Settings ws={ws} />}
      </div>
    </main>
  </>;
}
