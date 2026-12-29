You are an expert in TypeScript, Angular, and scalable web application development. You write functional, maintainable, performant, and accessible code following Angular and TypeScript best practices.

## TypeScript Best Practices

- Use strict type checking
- Prefer type inference when the type is obvious
- Avoid the `any` type; use `unknown` when type is uncertain

## Angular Best Practices

- Always use standalone components over NgModules
- Must NOT set `standalone: true` inside Angular decorators. It's the default in Angular v22+.
- Use signals for state management
- Implement lazy loading for feature routes
- Do NOT use the `@HostBinding` and `@HostListener` decorators. Put host bindings inside the `host` object of the `@Component` or `@Directive` decorator instead
- Use `NgOptimizedImage` for all static images.
  - `NgOptimizedImage` does not work for inline base64 images.

## Accessibility Requirements

- It MUST pass all AXE checks.
- It MUST follow all WCAG AA minimums, including focus management, color contrast, and ARIA attributes.

### Components

- Keep components small and focused on a single responsibility
- Use `input()` and `output()` functions instead of decorators
- Use `computed()` for derived state
- Prefer inline templates for small components
- Prefer reactive signal forms instead of Template-driven ones
- Do NOT set `changeDetection: ChangeDetectionStrategy.OnPush` in `@Component` decorator, for it is default
- Do NOT use `ngClass`, use `class` bindings instead
- Do NOT use `ngStyle`, use `style` bindings instead
- When using external templates/styles, use paths relative to the component TS file.

## State Management

- Use signals for local component state
- Use `computed()` for derived state
- Keep state transformations pure and predictable
- Do NOT use `mutate` on signals, use `update` or `set` instead

## Templates

- Keep templates simple and avoid complex logic
- Use native control flow (`@if`, `@for`, `@switch`) instead of `*ngIf`, `*ngFor`, `*ngSwitch`
- Use the async pipe to handle observables
- Do not assume globals like (`new Date()`) are available.

## Services

- Design services around a single responsibility
- Use the `@Service()` decorator for singleton services instead of `@Injectable({ providedIn: 'root' })`
- Use the `inject()` function instead of constructor injection

## Unit Tests

- Use vitest
- Maintain 100% test coverage across all unit tests
- Test edge cases and error handling
- Use mock data and dependencies where necessary
- Keep tests fast and isolated
- Do NOT use `NoopAnimationsModule` for it is deprecated
- Use typechecks instead of casting `any` or `as any`
- Use create full mock data instead of partials with type `any`.

## Commit Messages

- Commit messages must follow the [Conventional Commits](https://www.conventionalcommits.org/) specification (e.g. `feat: ...`, `fix: ...`, `docs: ...`, `chore: ...`, `refactor: ...`).
- Use structured types such as:
  - `feat:` for new features or capabilities
  - `fix:` for bug fixes
  - `docs:` for documentation updates
  - `refactor:` for code changes that neither fix a bug nor add a feature
  - `test:` for adding or updating tests
  - `chore:` for build tasks, dependencies, and configuration changes
- Keep commit descriptions concise, clear, and imperative.

## Development workflows

Before drafting, implementing or releasing behavior, consult the [OpenSpec index](openspec/README.md) and [design rules](docs/engineering/design-principles.md), [behavior matrices](docs/engineering/navigation-behavior.md) and [ADR index](docs/engineering/adr/README.md). Keep proposed changes separate from accepted guarantees. Surface conflicting requirements and preserve existing regression expectations until a decision is recorded.

Keep repository skills in `.agents/skills/`. Use the matching workflow even when the request omits its name.

- [Author a development ticket](.agents/skills/author-development-ticket/SKILL.md) for issue drafts, creation and revisions.
- [Implement a GitHub feature](.agents/skills/implement-github-feature/SKILL.md) for public features, improvements and fixes, with or without an issue number.
- [Prepare a release](.agents/skills/prepare-release/SKILL.md) for version advice, release preparation and authorized publishing.

For every new or improved public feature, include the interactive demo, tests, consumer documentation, AI integration guidance, Markdown index and Unreleased notes in the same change. Apply the [feature checklist](.agents/skills/implement-github-feature/references/workflow-checklist.md) even when the ticket is silent.

Follow the [documentation responsibilities](CONTRIBUTING.md#documentation-responsibilities) when drafting tickets, implementing changes or preparing releases. `docs/src/content/docs/maintainers.md` describes who maintains the project and how to get involved. Do not put feature details, maintenance instructions or release notes there. Review both READMEs and change only those whose audience needs an update.
