// Plantilla: calidad del código con las reglas recomendadas de eslint-plugin-sonarjs (el mismo motor que
// SonarQube/SonarLint para JS/TS), dentro del lint normal (ESLint 9+ con configuración plana).
//
// Cómo se adopta sin romper la CI con el código que ya existe:
//   1. Se activan todas las reglas recomendadas en `error`.
//   2. Se pasa el lint una vez y se apuntan en REGLAS_CON_HALLAZGOS las reglas que hoy tienen hallazgos: esas van
//      como `warn` (se ven en el lint y en el informe de calidad, no paran la CI). Anote la fecha y el commit.
//   3. Ninguna regla nueva entra en la lista para tapar un hallazgo nuevo: lo nuevo se corrige.
//   4. Cuando una regla de la lista llega a 0 hallazgos, se quita de la lista y pasa a `error`.
// La complejidad cognitiva, con umbral 15, sigue la misma lista.
//
// Uso en eslint.config.mjs:
//   import { calidadSonar } from './tools/eslint/sonarjs.mjs'
//   export default [ ...lo que ya tiene, calidadSonar ]
// Dependencia de desarrollo: eslint-plugin-sonarjs (versión exacta en package.json).
import sonarjs from 'eslint-plugin-sonarjs';

// Medido el <fecha> sobre <rama>@<commit>: <n> avisos en <m> reglas; el resto de las recomendadas, 0.
export const REGLAS_CON_HALLAZGOS = new Set([
  // 'sonarjs/cognitive-complexity',
  // 'sonarjs/no-identical-functions',
  // 'sonarjs/no-nested-conditional',
  // 'sonarjs/no-nested-template-literals',
]);

const nivel = (regla) => (REGLAS_CON_HALLAZGOS.has(regla) ? 'warn' : 'error');

const reglasSonar = Object.fromEntries(
  Object.entries(sonarjs.configs.recommended.rules)
    .filter(([, valor]) => valor !== 'off')
    .map(([regla]) => [regla, nivel(regla)]),
);

export const calidadSonar = {
  files: ['**/*.ts', '**/*.tsx', '**/*.mts', '**/*.cts', '**/*.js', '**/*.jsx', '**/*.mjs'],
  plugins: { sonarjs },
  rules: {
    ...reglasSonar,
    'sonarjs/cognitive-complexity': [nivel('sonarjs/cognitive-complexity'), 15],
  },
};
