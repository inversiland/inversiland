# React Native

Inversiland works with Fast Refresh. There is nothing to configure: when you save a file, the modules that React Native executes again are bound again.

This only happens in development. In production builds, and outside React Native, nothing changes.

## What happens when you save a file

| You edit | What happens |
| --- | --- |
| A component | It's refreshed. |
| A store, use case or repository used only by its module and the modules that import it | The new code is used and you stay on the same screen. |
| A provider that something else is already using, such as a global session | The app reloads, so that old and new versions are never mixed. |
| A singleton that declares `onDeactivation` or `@preDestroy`, once it has been created | The app reloads, so that its timers and subscriptions aren't duplicated. |

Singletons keep their data unless they, or something injected in them, have changed.

If the new code fails, the previous modules stay in place. Fix the error and save again.

## Recommendations

**Get stores while rendering or in `useMemo`.** React keeps what is in `useState` and `useRef` when it refreshes a component, so a store saved there would still be the old one.

```tsx
const store = useMemo(() => featureModuleContainer.get(FeatureStore), []);
```

**Declare how to clean up singletons that start timers or subscriptions.** Inversiland can't know that a constructor has started something. Without `onDeactivation`, each edit of that singleton leaves the previous one running until you reload.

```ts
{
  useClass: SessionStore,
  scope: "Singleton",
  onDeactivation: (store: SessionStore) => store.dispose(),
}
```

**Export only the root module from its file.** If `AppModule.ts` exports anything else, React Native reloads the app on every edit that reaches it.

**Prefer `useClass` to `useFactory` in the root module.** Its file is executed again on every edit and two factories can't be compared, so the app reloads if another module that hasn't been updated is using one.
