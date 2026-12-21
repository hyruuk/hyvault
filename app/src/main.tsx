import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { render } from 'preact';
import { App } from './app';
import './styles.css';
import './notes.css';

render(<App />, document.getElementById('app')!);
