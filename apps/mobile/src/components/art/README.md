# Norte app animations

Nine pigeon scenes and eight feature icons.

- This folder: the app component. It uses only `react-native-svg` and React Native's `Animated`.
- `packages/shared/src/brand/assets/animations/`: the same animations as standalone files for the website, admin panel or slides. Open them in a browser. React Native can't play these; use the component there.

## Use it

```tsx
import { NorteArt } from "@/components/art";

<NorteArt name="empty" size={220} label="" />
<NorteArt name="delivered" loop={false} />
<NorteArt name="iconFinding" size={96} />
```

| Prop | Default | What it does |
| --- | --- | --- |
| `name` | required | Which animation |
| `size` | 240 | Width and height in points |
| `loop` | true | `false` plays once and stops |
| `playing` | true | `false` holds a still frame |
| `backdrop` | true | `false` hides the soft circle |
| `label` | built in | Screen-reader text; pass `""` when nearby text already says it |

## Where each one could go

Only where it says something: an empty list, an error, a wait, a finished step. Never as filler inside a form.

| Name | Shows | Suggested place |
| --- | --- | --- |
| `shop` | Ticks a list as groceries drop into a basket | Customer Home, "Not listed? Describe any errand" |
| `delivery` | Rides the motorcycle | Rider Home while on a job |
| `tracking` | Flies over a map as the route fills in | Errand on the way |
| `pay` | Holds a receipt and tosses a peso coin | Pay at the door |
| `verified` | Holds a check shield | Rider approved |
| `empty` | Naps | "No errands yet", "No deliveries yet" |
| `delivered` | Hops with a full bag and confetti | Errand complete (`loop={false}`) |
| `offline` | Looks up at a crossed-out signal icon | "Couldn't load…" errors with a retry |
| `peek` | Looks over an edge, ducks and comes back | Sign-in, through `PeekingPigeon` (app only, no standalone file) |
| `iconShop`, `iconDelivery`, `iconRider`, `iconFinding`, `iconTracking`, `iconPay`, `iconVerified`, `iconDelivered` | Small versions without the pigeon | Service tiles, status rows, "Finding riders near you…" |

Every animation holds still when the phone's reduced-motion setting is on.
