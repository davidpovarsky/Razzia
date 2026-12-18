import type { useRoomJoin } from "@razzia/extensions/presentation/room-join"

export function AtelierJoinLine({
  join,
}: {
  join: ReturnType<typeof useRoomJoin>
}) {
  const phone = join.showPhone && join.dialNumber
  const pin = !join.pending && join.showPin && join.displayPin

  if (!phone && !pin) {
    return null
  }

  return (
    <div
      data-testid="atelier-join-line"
      dir="ltr"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        flexWrap: "wrap",
        marginInlineStart: "auto",
        gap: "0.65em",
        padding: "0.14em 0.9em",
        background: "#fff0f3",
        color: "#541839",
        border: "1px solid #cc9542",
        borderRadius: "1em",
        fontFamily: '"DM Sans",Arial,sans-serif',
        fontWeight: 800,
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1.2,
        maxWidth: "100%",
        overflowWrap: "anywhere",
        textShadow: "none",
        boxShadow: "none",
      }}
    >
      {phone && <bdi dir="ltr">{phone}</bdi>}
      {pin && (
        <bdi
          dir="ltr"
          style={{
            whiteSpace: "nowrap",
            borderLeft: phone ? "1px solid #cc9542" : undefined,
            paddingLeft: phone ? "0.65em" : 0,
          }}
        >
          <span style={{ fontSize: ".84em", color: "#8d2051" }}>PIN</span> {pin}
        </bdi>
      )}
    </div>
  )
}
