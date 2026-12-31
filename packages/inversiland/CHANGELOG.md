# Changelog

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.7.0 (2026-12-31)

### Added

- Support for Fast Refresh in React Native. See [React Native](https://github.com/inversiland/inversiland/blob/master/documentation/ReactNative.md).

### Changed

- Binding a provider that doesn't match any provider type now throws instead of being silently ignored.

### Fixed

- Providers with a class as `provide` were not registered when classes are compiled to functions, as in React Native with Hermes.

## 0.6.2 (2024-12-11)

### Added

- [react-native-clean-architecture](https://github.com/carlossalasamper/react-native-clean-architecture) project template.

### Changed

- Updated `@inversiland/metadata` version from `0.2.5-beta.0` to `0.2.5`.
- Updated `@inversiland/common` version from `1.4.0-beta.0` to `1.4.0`.
- Updated `@inversiland/core` version from `1.3.5-beta.1` to `1.3.5`.
- Updated `@inversiland/inversify` version from `6.1.5-beta.0` to `6.1.5`.

## 0.6.0 (2024-12-08)

### Added

- Added `innerContainer` property to `ModuleContainer` to access the Inversify container directly.
- Added `@inject` decorator to use by default for injecting dependencies. It makes the library usage easier.
- Added `@multiInject` decorator to use by default for injecting arrays of dependencies. It makes the library usage easier.
- Added `@multiInjectImported` decorator to make the API symmetrical.
- Added `get(serviceIdentifier: interfaces.ServiceIdentifier)` method to `ModuleContainer` to get a provider.
- Added `getAll(serviceIdentifier: interfaces.ServiceIdentifier)` method to `ModuleContainer` to get all providers.
- Added `isBound(serviceIdentifier: interfaces.ServiceIdentifier)` method to `ModuleContainer` to check if a provider is bound.
- Added `copyBindings` method to `ModuleContainer` to copy a subset of bindings from another container, filtering by metadata and applying a new constraint. This method is used to import dependencies from a container to another without having to merge all the bindings.
- Added `ExistingProvider` provider type to create an alias of a bound service in a module.

### Changed

- Renamed library from `inversify-sugar` to `inversiland`.
- Using forked inversify packages internally to make as many changes and improvements as necessary to the inversify source code.
- The `@provided` decorator is renamed to `@injectProvided`, since it is more meaningful.
- The `@allProvided` decorator is renamed to `@multiInjectProvided`, since it is more meaningful.
- The `@imported` decorator is renamed to `@injectImported` since it is more meaningful.
- `@imported` decorator will throw an exception when more than one provider is imported for the same `ServiceIdentifier`. You have to use `@multiInjectImported` from now the same way you do with local providers of a module.
- Renames `logMiddleware` to `debugMiddleware`.
- Changed `debug` boolean option for `logLevel` in order to config how logs behave.

### Fixed

- Providers `provide` property allows a `ServiceIdentifier` rather than the current limited type `string  | Symbol`.
- Applying `debugMiddleware` to every module container. It was only being applied to the `Inversiland.globalContainer`. Now you can debug resolutions in any module when `Inversiland.options.debug = true`.

## 0.5.9

### Added

- Initial release.
