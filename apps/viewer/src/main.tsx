import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import wasmUrl from 'canvaskit-wasm/bin/canvaskit.wasm?url';
import inter300 from '@expo-google-fonts/inter/300Light/Inter_300Light.ttf?url';
import inter400 from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import inter400i from '@expo-google-fonts/inter/400Regular_Italic/Inter_400Regular_Italic.ttf?url';
import inter500 from '@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf?url';
import inter600 from '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf?url';
import inter700 from '@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf?url';
import inter700i from '@expo-google-fonts/inter/700Bold_Italic/Inter_700Bold_Italic.ttf?url';
import inter800 from '@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf?url';
import './styles.css';
import { Viewer } from './viewer';
import { App, ViewerContext } from './ui/App';

// a pasta publicada (zaliel.json, arquivos/, imagens/, fontes/) fica ao lado do index.html
const base = new URL('./', location.href).pathname;

const viewer = new Viewer(base, {
  wasmUrl,
  interFiles: {
    '300': inter300,
    '400': inter400,
    '400-italic': inter400i,
    '500': inter500,
    '600': inter600,
    '700': inter700,
    '700-italic': inter700i,
    '800': inter800,
  },
});
void viewer.start();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ViewerContext.Provider value={viewer}>
      <App />
    </ViewerContext.Provider>
  </StrictMode>,
);
