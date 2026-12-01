// The privacy page's entry (privacy.html, static): the fonts, the stylesheet, the chosen theme and the switch that
// turns the usage statistics off in this browser (#592) – none of the editor's code.
import '@fontsource-variable/inter/wght.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './style.css';
import { initTheme } from './ui/theme.ts';
import { statsOptedOut, setStatsOptOut } from './ui/stats.ts';

initTheme();

const box = document.getElementById('stats-opt-out') as HTMLInputElement;
const note = document.getElementById('stats-opt-out-note')!;
const tell = () => { note.textContent = box.checked ? 'Your visits are not counted in this browser.' : 'Your visits are counted anonymously, as described above.'; };
box.checked = statsOptedOut();
box.disabled = false;
box.addEventListener('change', () => { setStatsOptOut(box.checked); tell(); });
tell();
