import SwiftUI

struct Palette {
    let background: Color
    let inks: [Color]
    init(_ theme: String) {
        let codes: [Int]
        switch theme {
        case "paper": codes = [0xf8f3eb,0xee9d40,0xa64762,0xd39791,0xf1d7bc,0x515489]
        case "forest": codes = [0x0c2e28,0xffe19a,0x93deba,0x427f78,0x23534d,0xb0c9fc]
        default: codes = [0x100e12,0xffda9d,0xeca6b9,0x855e79,0x49364f,0xb8c5ed]
        }
        let colors = codes.map { n in
            Color(red: Double(n >> 16)/255, green: Double((n >> 8) & 255)/255, blue: Double(n & 255)/255)
        }
        background = colors[0]
        inks = Array(colors.dropFirst())
    }
}

// Same 360 x 108 commands as app/shared/scene.ts.
struct Art: View {
    let scene: Feed.Scene
    let palette: Palette

    var body: some View {
        Canvas { context, size in
            let scale = min(size.width/360, size.height/108)
            context.translateBy(x: (size.width-360*scale)/2, y: (size.height-108*scale)/2)
            context.scaleBy(x: scale, y: scale)
            for p in scene.shapes.prefix(200) {
                guard (4...160).contains(p.count), p.allSatisfy({ $0.isFinite && abs($0)<=720 }),
                      let ink = Int(exactly: p[0]), (0..<15).contains(ink) else { continue }
                let color = palette.inks[ink%5].opacity([1.0,0.48,0.22][ink/5])
                var path = Path()
                var stroke = false
                func point(_ i: Int) -> CGPoint { CGPoint(x: p[i], y: p[i+1]) }
                switch p.count {
                case 4, 6:
                    let rx = abs(p[3]), ry = p.count == 6 ? abs(p[4]) : rx
                    let oval = CGRect(x: -rx, y: -ry, width: 2*rx, height: 2*ry)
                    stroke = p.count == 6
                    let transform = CGAffineTransform(translationX: p[1], y: p[2])
                        .rotated(by: stroke ? p[5] * .pi / 180 : 0)
                    path.addEllipse(in: oval, transform: transform)
                case 5:
                    path.move(to: point(1))
                    path.addLine(to: point(3))
                    stroke = true
                default:
                    stroke = p.count == 10 && p[9] == 1
                    guard stroke || (p.count-3)%6 == 0 else { continue }
                    path.move(to: point(1))
                    for i in stride(from: 3, to: p.count-5, by: 6) {
                        path.addCurve(to: point(i+4), control1: point(i), control2: point(i+2))
                    }
                    if !stroke { path.closeSubpath() }
                }
                if stroke { context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 1, lineCap: .round)) }
                else { context.fill(path, with: .color(color)) }
            }
        }.aspectRatio(360.0/108.0, contentMode: .fit)
    }
}
