import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { render } from 'preact';
import { App } from './app';
import { loadTheme } from './theme';
import './styles.css';
import './notes.css';

loadTheme();
render(<App />, document.getElementById('app')!);
