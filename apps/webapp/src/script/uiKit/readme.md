# Wire

This repository is part of the source code of Wire. You can find more information at [wire.com](https://wire.com) or by contacting opensource@wire.com.

You can find the published source code at [github.com/wireapp](https://github.com/wireapp).

For licensing information, see the attached LICENSE file and the list of third-party licenses at [wire.com/legal/licenses/](https://wire.com/legal/licenses/).

## React UI Kit

### Development

```bash
rtk npx just test --project unit apps/webapp/src/script/uiKit
```

Component tests that render into a DOM add `/** @vitest-environment jsdom */` after the license header. Tests that only exercise pure component logic stay in the default Node environment, including `.tsx` files. React Testing Library suites normally import `reactTestSetup` for the act lifecycle and cleanup. Suites with custom cleanup ordering import only `reactActTestSetup` and retain their local cleanup. Add the DOM matcher, test-ID or observer setup only when the suite needs it.

### Creating New Components

When creating a new component, follow these guidelines:

1. **Choose the Right Category**

   - Place your component in the appropriate category folder under `apps/webapp/src/script/uiKit/`:
     - `dataDisplay/`: For data visualization components (tables, lists)
     - `identity/`: Design system, theme, colors, etc.
     - `inputs/`: For form controls and input elements
     - `layout/`: For structural components
     - `navigation/`: For navigation-related components
     - `surface/`: For containers, cards, modals, and overlays
     - `typography/`: For text-related components
     - `utils/`: For utility components

2. **Component Structure** Create a folder for your component with the files it needs:

   ```
   uiKit/
   └── inputs/
       └── button/
           ├── button.tsx
           ├── button.styles.ts  # When styles need their own file
           └── button.test.tsx   # For behavior that needs coverage
   ```

3. **Component File (componentName.tsx)**

   - Use TypeScript
   - Include proper type definitions
   - Document public props and non-obvious behavior
   - Follow the existing component patterns

4. **Styles and Tests**

   - Keep styles in a separate file when that matches the component's organization
   - Add focused tests for observable behavior and important variants

5. **Direct Consumer Imports**
   - Import components, types, and utilities from the files that define them
   - Do not add a forwarding `index.ts` file

Example:

```tsx
// button.tsx
import type {JSX} from 'react';

export type ButtonProps = {
  readonly label: string;
};

export function Button(options: ButtonProps): JSX.Element {
  return <button>{options.label}</button>;
}

// buttonLink/buttonLink.tsx
import {Button} from '../button/button';
import type {ButtonProps} from '../button/button';
```

Remember to:

- Follow the existing naming conventions
- Add proper TypeScript types
- Export only the component API that consumers need
- Cover behavior with focused tests
