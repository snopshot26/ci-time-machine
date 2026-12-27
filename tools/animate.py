"""Render the README loop locally with Pillow 11+. Run from any directory."""

from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw, ImageFont

OUTPUT = Path(__file__).resolve().parents[1] / "assets" / "timeline.gif"
W, H, S = 1000, 492, 2
BG, LIME, PURPLE, ORANGE = "#0c1017", "#c0fb76", "#a99bff", "#ffac62"
WHITE, MUTED, GRID = "#f3f6ff", "#a3afc1", "#263040"
LEFT, STEP, HEIGHT = 218, 74, 48


@lru_cache(None)
def font(size, fixed):
    # Lato / Fira Code on Linux. DejaVu and Pillow provide portable fallbacks.
    names = (
        ("firacode/FiraCode-SemiBold.ttf", "dejavu/DejaVuSansMono-Bold.ttf")
        if fixed
        else ("lato/Lato-Bold.ttf", "dejavu/DejaVuSans-Bold.ttf")
    )
    for name in names:
        try:
            return ImageFont.truetype(
                Path("/usr/share/fonts/truetype") / name, size * S
            )
        except OSError:
            pass
    return ImageFont.load_default(size=size * S)


def clock(seconds):
    minutes, rest = divmod(seconds, 60)
    return f"{minutes}:{rest:02d}"


def render(unit, build, phase):
    canvas = Image.new("RGB", (W * S, H * S), BG)
    pen = ImageDraw.Draw(canvas)
    elapsed = max(unit, build + 240)

    def label(x, y, value, size, color=WHITE, anchor="lm", fixed=False):
        pen.text(
            (x * S, y * S), value, fill=color, font=font(size, fixed), anchor=anchor
        )

    def line(x, y, x2, y2, color, width=1):
        pen.line((x * S, y * S, x2 * S, y2 * S), fill=color, width=width * S)

    def rect(x, y, x2, y2, color, radius=0):
        pen.rounded_rectangle(
            (x * S, y * S, x2 * S, y2 * S), radius=radius * S, fill=color
        )

    # Rewind glyph, project identity and wall clock.
    for x in (40, 59):
        pen.polygon(
            [(x * S, 53 * S), ((x + 16) * S, 40 * S), ((x + 16) * S, 66 * S)], fill=LIME
        )
    label(92, 51, "CI Time Machine", 36)
    label(40, 91, "SnopShot", 18, MUTED, fixed=True)
    rect(225, 86, 237, 98, LIME, 3)
    label(247, 91, "Critical path", 18, MUTED)
    rect(380, 86, 392, 98, PURPLE, 3)
    label(402, 91, "Parallel", 18, MUTED)
    label(735, 68, "ELAPSED", 18, MUTED, "rm", True)
    label(963, 62, clock(elapsed), 64, LIME if elapsed <= 420 else WHITE, "rm", True)
    line(40, 123, 960, 123, GRID)

    for minute in range(11):
        x = LEFT + minute * STEP
        line(x, 178, x, 385, GRID if minute % 2 == 0 else "#19212e")
        if minute % 2 == 0:
            label(x, 402, f"{minute}m", 16, MUTED, "mm", True)

    target = LEFT + STEP * 7
    label(target, 154, "TARGET 7:00", 19, ORANGE, "mm", True)
    for y in range(173, 390, 10):
        line(target, y, target, y + 5, ORANGE, 2)

    junction = LEFT + round(STEP * build / 60)
    # The dependency elbow follows the end of Build as its duration changes.
    line(junction - 13, 226, junction - 13, 280, LIME, 2)
    line(junction - 13, 280, junction + 6, 280, LIME, 2)

    bars = (
        ("Build", 204, 0, build, LIME),
        ("Browser tests", 280, build, 240, LIME),
        ("Unit tests", 356, 0, unit, PURPLE),
    )
    for name, y, start, duration, color in bars:
        x0 = LEFT + round(STEP * start / 60)
        x1 = LEFT + round(STEP * (start + duration) / 60)
        label(40, y, name, 24)
        top, bottom = y - HEIGHT // 2, y + HEIGHT // 2
        rect(x0, top, x1, bottom, color, 9)
        label((x0 + x1) // 2, y - 1, clock(duration), 26, BG, "mm", True)
        if name == "Unit tests" and unit < 480:
            old = LEFT + 8 * STEP
            for x in range(x1 + 5, old - 6, 12):
                line(x, y, x + 6, y, "#7269a6", 2)
            line(old, y - 6, old, y + 6, "#7269a6", 2)

    # Keep the goal readable even where it crosses a solid bar.
    for _, y, start, duration, _ in bars:
        if start < 420 < start + duration:
            middle = start + duration / 2
            if abs(middle - 420) > 30:
                for row in range(y - 21, y + 22, 10):
                    line(target, row, target, row + 5, "#81511d", 2)

    rect(0, 428, W, H, "#141c28")
    color = PURPLE if phase == 1 else LIME
    messages = [
        "Browser tests wait for Build.",
        "Cut Unit tests in half. The finish time stays the same.",
        "A faster Build starts Browser tests earlier.",
        "Target met. The workflow finishes 3 minutes sooner.",
    ]
    for i in range(3):
        x = 40 + i * 25
        rect(x, 457, x + 18, 463, color if i == min(phase, 2) else "#384459", 3)
    label(136, 459, messages[phase], 23, color)
    return canvas.resize((W, H), Image.Resampling.LANCZOS)


def frames():
    yield render(480, 360, 0), 1650
    for n in range(1, 17):
        unit = 480 - round(240 * n / 16)
        yield render(unit, 360, 1), 80 if n < 16 else 1800
    for n in range(1, 25):
        build = 360 - round(180 * n / 24)
        yield render(240, build, 2 if n < 24 else 3), 80 if n < 24 else 2500


def main():
    pictures, delays = [], []
    palette = None
    for image, delay in frames():
        if palette is None:
            # Reserve the narrow goal line and caption colors during quantization.
            palette = image.quantize(colors=96)
            colors = palette.getpalette()[: 96 * 3]
            for color in [
                ORANGE,
                "#81511d",
                "#7269a6",
                "#384459",
                "#e59257",
                "#915f37",
                "#593b2a",
            ]:
                colors.extend(ImageColor.getrgb(color))
            palette.putpalette(colors)
        pictures.append(image.quantize(palette=palette, dither=Image.Dither.NONE))
        delays.append(delay)
    OUTPUT.parent.mkdir(exist_ok=True)
    pictures[0].save(
        OUTPUT,
        save_all=True,
        append_images=pictures[1:],
        duration=delays,
        disposal=1,
        optimize=True,
        loop=0,
    )
    print(f"{OUTPUT.name}: {len(pictures)} frames, {OUTPUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
