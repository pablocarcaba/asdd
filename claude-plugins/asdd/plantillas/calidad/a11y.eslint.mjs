// Plantilla ASDD: accesibilidad estática con eslint-plugin-jsx-a11y, SOLO para la pasada de las versiones mayores
// (accesibilidad-version-mayor.sh). No va en el lint normal: la accesibilidad del día a día la cubren las pruebas
// con axe-core. El guion instala ESLint, el plugin y el analizador de TypeScript en una carpeta temporal y la pasa
// en A11Y_MODULOS; los componentes que se analizan, en A11Y_ARCHIVOS. Copie a tools/accesibilidad/.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const modulos = process.env.A11Y_MODULOS;
if (!modulos) throw new Error('Falta A11Y_MODULOS: use accesibilidad-version-mayor.sh');
const requerir = createRequire(join(modulos, 'node_modules', '_'));
const jsxA11y = requerir('eslint-plugin-jsx-a11y');
const tseslint = requerir('typescript-eslint');

export default [
  { ignores: ['**/dist/**', '**/build/**', '**/node_modules/**', '**/coverage/**'] },
  {
    files: [process.env.A11Y_ARCHIVOS || 'src/**/*.{tsx,jsx}'],
    ignores: ['**/*.test.tsx', '**/*.spec.tsx', '**/*.test.jsx', '**/*.spec.jsx'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'jsx-a11y': jsxA11y },
    rules: jsxA11y.flatConfigs.recommended.rules,
  },
];
