import { APP_NAME, VERSION } from '@core/index';

export function App() {
  return (
    <main className="app">
      <h1>{APP_NAME}</h1>
      <p>
        v{VERSION} — {window.epigimp.platform}
      </p>
    </main>
  );
}
