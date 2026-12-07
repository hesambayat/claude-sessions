// Defines <dot-text> and <dot-meter>. Import it once, for its effect, in a browser page.

import { DotMeter } from './dot-meter.js';
import { DotText } from './dot-text.js';

if (!customElements.get('dot-text')) {
  customElements.define('dot-text', DotText);
  customElements.define('dot-meter', DotMeter);
}
