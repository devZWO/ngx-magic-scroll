---
title: Maintainers
description: Who maintains ngx-magic-scroll and how to contribute.
---

`ngx-magic-scroll` is developed and maintained by devZWO GmbH. The library focuses on coordinating anchor scrolling, Angular Router navigation and changing content through a small, declarative API.

## About devZWO

devZWO GmbH is a software engineering and consulting company developing business applications. The company also supports teams through Angular coaching and technical consulting.

Learn more on the [devZWO website](https://devzwo.com) or explore projects on [GitHub](https://github.com/devZWO).

## Contributing

Contributions are welcome, whether you want to fix a bug, improve documentation or discuss a feature. Start with the [repository](https://github.com/devZWO/ngx-magic-scroll) and read the [contribution guide](https://github.com/devZWO/ngx-magic-scroll/blob/main/CONTRIBUTING.md) for setup, testing and release guidance.

For larger changes, open an issue first to discuss the use case and proposed approach. Keep pull requests focused, describe the resulting behavior and link any related issues. Include meaningful tests for behavior changes and update documentation when the public API changes.

## Reporting issues

Open a [GitHub issue](https://github.com/devZWO/ngx-magic-scroll/issues) for bugs or feature requests. For a bug, include:

- A minimal reproduction and steps to reproduce it.
- Expected behavior and actual behavior.
- Angular and library versions, plus the browser and version.
- The affected layout: document or nested scrolling, sticky headers and asynchronous content where relevant.
- The initial URL fragment and navigation steps if the issue involves restoration.

For a feature request, describe the application use case and the behavior you need.

## Project philosophy

- Keep the public API small and declarative.
- Integrate with Angular Router, signals and resources.
- Use stable anchor IDs to preserve navigation across data and layout changes.
- Verify browser behavior through realistic examples.

## License

`ngx-magic-scroll` is released under the [MIT License](https://github.com/devZWO/ngx-magic-scroll/blob/main/LICENSE). Contributions are submitted under the same license; only submit material you have the right to contribute.
