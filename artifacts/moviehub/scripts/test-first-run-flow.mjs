import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const experience = readFileSync(path.join(projectDir, 'components/FirstRunExperience.tsx'), 'utf8');
const onboarding = readFileSync(path.join(projectDir, 'app/onboarding.tsx'), 'utf8');
const home = readFileSync(path.join(projectDir, 'app/(tabs)/index.tsx'), 'utf8');
const anchors = readFileSync(path.join(projectDir, 'lib/FirstRunTourAnchors.ts'), 'utf8');
const tabs = readFileSync(path.join(projectDir, 'app/(tabs)/_layout.tsx'), 'utf8');
const preferences = readFileSync(path.join(projectDir, 'lib/UserPreferences.tsx'), 'utf8');

for (const image of ['welcome-movies.jpg', 'welcome-sports.jpg', 'welcome-live-channels.jpg']) {
  assert.ok(existsSync(path.join(projectDir, 'assets/images', image)), `${image} should be bundled with the Expo app`);
  assert.ok(experience.includes(image), `${image} should be assigned to a welcome slide`);
}
assert.match(experience, /source=\{intro\.image\}/,
  'each welcome slide should use its own provided image');
assert.match(experience, /position: 'absolute', top: 0, left: 0, right: 0, bottom: 0/,
  'welcome artwork should fill the screen behind its controls');
assert.match(experience, /testID=\{isPermissionStep \? 'first-run-finish' : 'first-run-next'\}/,
  'the next button should remain available over the full-screen welcome image');

assert.match(experience, /const FLOW_LENGTH = INTRO_SCREENS\.length \+ 2;/,
  'the intro, genre selection, and optional notification step should all be counted');
assert.match(experience, /useWindowDimensions\(\)/,
  'welcome screens should adapt to the current device viewport');
assert.match(experience, /const compact = screenHeight < 720;/,
  'compact layouts should be enabled for shorter phone screens');
assert.match(experience, /style=\{\{ flex: 1 \}\}/,
  'the genre choices should scroll within the available screen space');
assert.match(experience, /testID=\{isPermissionStep \? 'first-run-finish' : 'first-run-next'\}/,
  'the final onboarding action should remain distinct from the next-step action');
assert.match(experience, /testID="first-run-skip-alerts"/,
  'notification permission must remain optional at the end of onboarding');
assert.match(onboarding, /setOnboardingComplete\(true\)/,
  'finishing onboarding should persist its completion');
assert.match(onboarding, /router\.replace\('\/\(tabs\)'\)/,
  'finishing onboarding should continue into the app');
assert.match(home, /tourSteps\.length - 1 \? setTourStep\(\(current\) => current \+ 1\) : finishTour\(\)/,
  'the quick tour should advance and finish on its last step');
assert.match(home, /setTourStep\(\(current\) => Math\.max\(0, current - 1\)\)/,
  'the quick tour should allow viewers to return to a previous step');
assert.match(home, /setAppTourComplete\(true\)/,
  'finishing or skipping the tour should persist completion');
assert.match(home, /useEffect\(\(\) => \{\s*setTourCardLayout\(\{ width: 0, height: 0 \}\);\s*\}, \[tourStep\]\)/,
  'each tour step should recalculate its callout position');
assert.match(home, /cardFitsAbove \|\| !cardFitsBelow/,
  'tour callouts should choose a visible position around the highlighted tab');
assert.match(home, /tourCardAbove \? tourCardTop \+ tourCardLayout\.height \+ 7 : holeBottom \+ 7/,
  'the callout connector should point from the card toward the highlighted control');
assert.match(anchors, /listeners\.forEach\(\(listener\) => listener\(route, frame\)\)/,
  'newly measured tab positions should update the tour');
assert.match(tabs, /publishTourAnchor\(route, \{ x, y, width: measuredWidth, height: measuredHeight \}\)/,
  'the tab bar should publish current on-screen target bounds');
assert.match(preferences, /setAppTourComplete = useCallback/,
  'the tour completion flag should persist through the shared preferences store');

console.log('First-run flow checks passed: responsive welcome, optional alerts, completion persistence, and Quick Tour navigation and positioning.');
