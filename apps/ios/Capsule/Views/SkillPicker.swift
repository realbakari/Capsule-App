import SwiftUI

/*
 * Choosing a skill for the next message. The attached one sits on top with a
 * way to remove it, then the ones used lately, then every skill by name; a
 * search ranks names before descriptions.
 */
struct SkillPicker: View {
    let skills: [SkillInfo]
    @Binding var selection: SkillInfo?
    @Environment(\.dismiss) private var dismiss
    @Environment(Workspace.self) private var workspace
    @State private var preview: SkillInfo?
    @State private var query = ""
    @State private var recent = RecentSkills.load()

    @State private var provider: String?
    private var searching: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var providers: [String] { Set(skills.compactMap { $0.provider?.name }).sorted() }

    var body: some View {
        let groups = SkillSearch.sections(skills, query: query, provider: provider, attached: selection?.id, recent: recent)
        NavigationStack {
            CapsuleList {
                if !providers.isEmpty {
                    Picker("Collection", selection: $provider) {
                        Text("All skills").tag(String?.none)
                        ForEach(providers, id: \.self) { name in
                            Text(name).tag(Optional(name))
                        }
                    }
                    .pickerStyle(.menu)
                }
                if let selection, !searching, provider == nil {
                    Section(titled: "Attached") {
                        SkillRow(skill: selection, selected: true, preview: $preview) { dismiss() }
                        Button("Remove skill", systemImage: "xmark.circle", role: .destructive) {
                            self.selection = nil
                            Haptics.selection()
                            dismiss()
                        }
                    }
                }
                if !groups.recent.isEmpty {
                    Section(titled: "Recent") {
                        ForEach(groups.recent) { skill in SkillRow(skill: skill, selected: skill.id == selection?.id, preview: $preview) { pick(skill) } }
                    }
                }
                Section {
                    ForEach(groups.remaining) { skill in SkillRow(skill: skill, selected: skill.id == selection?.id, preview: $preview) { pick(skill) } }
                } header: {
                    if !groups.remaining.isEmpty { Text(searching ? "Results" : "Installed").foregroundStyle(Color.textMuted) }
                } footer: {
                    if groups.remaining.isEmpty && (searching || provider != nil) {
                        Text("No matching skills. Try another name or collection.").foregroundStyle(Color.textMuted)
                    }
                }
            }
            .listSectionSpacing(.compact)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Search skills"))
            .navigationTitle("Skills")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(item: $preview) { skill in
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        SkillBadge(skill: skill, size: 52)
                        Text(skill.name).font(.title2.bold())
                        if let provider = skill.provider {
                            Text(provider.name).font(.subheadline).foregroundStyle(Color.textMuted)
                        }
                        if let description = skill.description, !description.isEmpty {
                            Text(description).textSelection(.enabled)
                        } else {
                            Text("No description available.").foregroundStyle(Color.textMuted)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(24)
                }
                .navigationTitle("Skill details")
                .safeAreaInset(edge: .bottom) {
                    Button { pick(skill) } label: {
                        Text(selection?.id == skill.id ? "Keep attached" : selection == nil ? "Attach to next message" : "Replace attached skill")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .padding()
                    .background(.bar)
                }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private func pick(_ skill: SkillInfo) {
        selection = skill
        if !workspace.isSample { RecentSkills.record(skill.id) }
        Haptics.selection()
        dismiss()
    }
}

private struct SkillRow: View {
    let skill: SkillInfo
    let selected: Bool
    @Binding var preview: SkillInfo?
    let action: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            Button(action: action) {
                HStack(spacing: 12) {
                    SkillBadge(skill: skill, size: 36)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(skill.name).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary)
                        if let provider = skill.provider { Text(provider.name).font(.caption).foregroundStyle(Color.textMuted) }
                        if let detail = skill.description, !detail.isEmpty {
                            Text(detail).font(.subheadline).foregroundStyle(Color.textMuted).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    Spacer(minLength: 8)
                    if selected {
                        Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Color.textPrimary)
                    }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(selected ? .isSelected : [])
            Button { preview = skill } label: {
                Image(systemName: "info.circle")
                    .frame(width: 44, height: 44, alignment: .trailing)
                    .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Details for \(skill.name)")
        }
    }
}

struct SkillBadge: View {
    let skill: SkillInfo
    let size: CGFloat

    // The phone receives provider names only. Artwork stays local, even when offline.
    private var artwork: String? {
        switch skill.provider?.name {
        case "Chrome DevTools": "SkillChromeDevTools"
        case "Firebase": "SkillFirebase"
        case "Google Antigravity SDK": "SkillGoogleAntigravitySDK"
        case "Science Overview": "SkillScienceOverview"
        case "Android CLI": "SkillAndroidCLI"
        default: nil
        }
    }

    private var mark: (String, Color) {
        switch skill.provider?.name {
        case "Modern Web Guidance": return ("safari.fill", .blue)
        case "Genomics": return ("waveform.path.ecg", .green)
        case "Chemistry": return ("flask.fill", .blue)
        case "Structural Biology": return ("atom", .indigo)
        case "Scientific Literature": return ("books.vertical.fill", .orange)
        default:
            let name = skill.name.lowercased()
            if name.contains("review") { return ("text.magnifyingglass", .blue) }
            if name.contains("test") { return ("checkmark.seal.fill", .green) }
            if name.contains("design") || name.contains("image") { return ("paintbrush.fill", .orange) }
            if name.contains("git") { return ("point.3.connected.trianglepath.dotted", .orange) }
            if name.contains("ios") || name.contains("swift") { return ("iphone", .blue) }
            return ("wand.and.stars", .teal)
        }
    }

    var body: some View {
        Group {
            if let artwork {
                Image(artwork).resizable().scaledToFit()
            } else {
                Image(systemName: mark.0)
                    .font(.system(size: size * 0.5, weight: .medium))
                    .foregroundStyle(mark.1)
                    .frame(width: size, height: size)
                    .background(mark.1.opacity(0.12), in: RoundedRectangle(cornerRadius: size * 0.26))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
