import SwiftUI
import WidgetKit

struct Card: TimelineEntry {
    let date: Date
    let feed: Feed?
    let index: Int
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Card { Card(date: Date(), feed: nil, index: 0) }

    func getSnapshot(in context: Context, completion: @escaping (Card) -> Void) {
        let hills = Feed.Scene(label: "ZEN HORIZON", shapes: [
            [0,245,39,19], [2,0,85,110,12,212,100,360,41,1], [1,0,95,120,110,184,30,360,91,1]
        ])
        let sample = Feed(titles: ["Read a chapter", "Water the plants"],
                          settings: .init(minutes: 0, theme: "midnight", showHeader: true, gallery: [hills]))
        completion(Card(date: Date(), feed: sample, index: 0))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Card>) -> Void) {
        Task {
            do {
                let feed = try await Vault.load(Vault.read())
                let now = Date()
                let rotating = feed.settings.minutes > 0 && feed.settings.gallery.count > 1
                let seconds = Double(max(5, feed.settings.minutes)) * 60
                let slot = Int(now.timeIntervalSince1970 / seconds)
                let count = rotating ? max(1, Int(21600 / seconds)) : 1
                let entries = (0..<count).map { offset in
                    Card(date: offset == 0 ? now : Date(timeIntervalSince1970: Double(slot+offset)*seconds),
                         feed: feed, index: rotating ? (slot+offset)%feed.settings.gallery.count : 0)
                }
                completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(1800))))
            } catch {
                let now = Date()
                completion(Timeline(entries: [Card(date: now, feed: nil, index: 0)],
                                    policy: .after(now.addingTimeInterval(900))))
            }
        }
    }
}

struct Face: View {
    @Environment(\.widgetFamily) private var family
    let card: Card

    var body: some View {
        let palette = Palette(card.feed?.settings.theme ?? "midnight")
        VStack(alignment: .leading, spacing: 6) {
            if let feed = card.feed {
                if family == .accessoryRectangular {
                    Label("Today", systemImage: "sun.max")
                    Text("\(feed.titles.count) selected")
                } else {
                    let scene = feed.settings.gallery[card.index]
                    if feed.settings.showHeader || scene.shapes.isEmpty {
                        Text(scene.label).font(.caption2).foregroundStyle(palette.inks[1])
                    }
                    Art(scene: scene, palette: palette)
                    ForEach(feed.titles.indices, id: \.self) { i in
                        Text("•  " + feed.titles[i]).font(.callout).fixedSize(horizontal: false, vertical: true)
                    }
                }
            } else {
                Text("Open hyvault to connect or refresh")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .foregroundStyle(family == .accessoryRectangular ? Color.primary : palette.inks[4])
        .privacySensitive()
        .containerBackground(for: .widget) { palette.background }
    }
}

@main
struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: Vault.kind, provider: Provider()) { Face(card: $0) }
            .configurationDisplayName("hyvault Today")
            .description("A quiet landscape above your tasks.")
            .supportedFamilies([.systemLarge, .accessoryRectangular])
    }
}
