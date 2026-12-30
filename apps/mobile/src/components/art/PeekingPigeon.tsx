import { View } from "react-native";
import Svg, { G, Path } from "react-native-svg";

import { NorteArt } from "./NorteArt";

/** Scene units of the `peek` drawing. */
const BOX = 200;
/** Where the edge it hides behind cuts the drawing: just under the eyes. */
const EDGE = 134;
/** The wingtips' own strip, starting this far above the edge. */
const TIPS = { above: 9, height: 30 };

/** Three feathers curled over the edge. */
const FEATHERS = [
  { x: 0, d: "M0 9a6.5 8 0 0 1 13 0v9a6.5 7 0 0 1 -13 0z", fill: "#60688C" },
  { x: 11, d: "M0 7a7 7 0 0 1 14 0v15a7 7 0 0 1 -14 0z", fill: "#77839A" },
  { x: 23, d: "M0 9a6.5 8 0 0 1 13 0v9a6.5 7 0 0 1 -13 0z", fill: "#60688C" },
];

/**
 * The pigeon looking over the top edge of whatever contains it, wingtips holding on. Put it inside the surface it hides
 * behind; it sits above that surface's top edge and takes no room.
 */
export function PeekingPigeon({ size, right }: { size: number; right: number }) {
  const unit = size / BOX;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", top: -EDGE * unit, right, width: size, height: (EDGE + TIPS.height) * unit }}
    >
      <View style={{ height: EDGE * unit, overflow: "hidden" }}>
        <NorteArt name="peek" size={size} label="" />
      </View>
      <Svg
        width={size}
        height={TIPS.height * unit}
        viewBox={`0 0 ${BOX} ${TIPS.height}`}
        style={{ position: "absolute", left: 0, top: (EDGE - TIPS.above) * unit }}
      >
        {[14, 146].map((left) => (
          <G key={left}>
            {FEATHERS.map((f) => (
              <Path key={f.x} d={f.d} fill={f.fill} transform={`translate(${left + f.x} 0)`} />
            ))}
          </G>
        ))}
      </Svg>
    </View>
  );
}
