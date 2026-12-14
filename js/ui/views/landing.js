// Home: the landing page, the first thing every visitor sees. Its buttons lead into the tool, or to the
// sign-in page when sign-in is switched on.
import { esc, icon } from '../dom.js';
import { brand, mascot } from './auth.js';

const FEATURES = [
  ['Personas and proficiency', 'Pick the people an initiative touches and set the level each one needs, domain by domain.'],
  ['Learning and assessment modes', 'The framework proposes the right modes for every level. Anything outside it is flagged as a deviation.'],
  ['Learning paths from your activities', 'Upload the platform\u2019s activity list and get a week-by-week path for each persona.'],
  ['A Design Document for the vendor', 'Everything lands in one hand-off document, ready to download and send.'],
  ['Rafeeq, your AI companion', 'Polishes wording and suggests improvements on every screen.'],
  ['Review and approval gates', 'Senior review, team-lead approval and escalation, with a full activity log.']
];
// The headline arrives word by word; the last two words are accented and underlined.
const HEADLINE = [['Turn'], ['platform'], ['change'], ['into'], ['user adoption.', 1]];
const orbitDelay = () => -(Date.now() % 600000) / 1000;

// "Sign in" only when sign-in is on and nobody is signed in; otherwise the button opens the Dashboard.
export const landingEnterLabel = s => (s.auth && s.auth.mode === 'signed-out' ? 'Sign in' : 'Dashboard');

export function landingView(s) {
  return `<div class="landing">
    <section class="landing-hero" style="--t:${orbitDelay()}s">
      <div class="stars st1"></div><div class="stars st2"></div>
      <div class="landing-wrap">
        <header class="landing-nav">${brand}
          <span class="landing-nav-right"><nav class="landing-links" aria-label="Help"><button type="button" data-act="landing-help">${icon('help', 15)} How to use</button></nav>
          <button class="btn landing-pill" type="button" data-act="landing-enter"><span id="landing-enter-label">${esc(landingEnterLabel(s))}</span> ${icon('arrow', 14)}</button></span>
        </header>
        <div class="landing-grid">
          <div class="landing-copy">
            <span class="eyebrow">Common Digital Platforms</span>
            <h1 aria-label="Turn platform change into user adoption.">${HEADLINE.map(([w, acc], i) => `<span class="lw${acc ? ' acc' : ''}" aria-hidden="true"><i style="--i:${i}">${w}</i></span>`).join(' ')}</h1>
            <p>One guided flow from business need to a vendor-ready Design Document. Rafeeq, your AI companion, is on hand to help whenever you need it.</p>
            <div class="landing-cta">
              <button class="btn landing-main" type="button" data-act="landing-start">Start a new initiative ${icon('arrow', 15)}</button>
              <button class="btn landing-ghost" type="button" data-act="landing-more">See what it does</button>
            </div>
            <button class="landing-help" type="button" data-act="landing-help">New here? Read the step-by-step guide ${icon('arrow', 13)}</button>
          </div>
          <div class="landing-bot">${mascot()}</div>
        </div>
      </div>
    </section>
    <section class="landing-video" id="landing-video"><div class="landing-wrap">
      <span class="eyebrow">See how it works</span>
      <h2>From go-live day back to the learning design</h2>
      <div class="landing-player"><video controls preload="none" playsinline poster="assets/intro-poster.webp" aria-label="CDP Learning Accelerator introduction video">
        <source src="assets/intro.mp4" type="video/mp4"><track kind="captions" src="assets/intro.vtt" srclang="en" label="English">
      </video></div>
    </div></section>
    <section class="landing-features" id="landing-features"><div class="landing-wrap">
      <span class="eyebrow">What you get</span>
      <h2>Everything a learning design needs, in one flow</h2>
      <p class="landing-sub">Built on the CDP Learning Framework, so every initiative is designed the same way and nothing is left blank.</p>
      <div class="landing-cards">${FEATURES.map(([t, d]) => `<div class="landing-card"><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('')}</div>
    </div></section>
    <section class="landing-final"><div class="landing-wrap">
      <h2>Ready when your next platform is.</h2>
      <button class="btn landing-main" type="button" data-act="landing-start">Start a new initiative ${icon('arrow', 15)}</button>
    </div></section>
  </div>`;
}
