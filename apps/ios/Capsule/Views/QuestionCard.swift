import SwiftUI

/*
 * A question the agent stopped to ask, answered with its own choices.
 *
 * One question at a time, with progress when there are several. A single
 * choice and a typed answer replace each other; several choices and a typed
 * one go together. "Don't answer" lets the agent carry on with its own
 * judgement. An answer is sent once: if it can't be confirmed, the card
 * says so and leaves the choice to the user rather than resending.
 */
struct QuestionCard: View {
    @Environment(Workspace.self) private var workspace
    let approval: Approval
    /// False once the run that asked has ended; the question can't be answered.
    let runIsLive: Bool
    /// Holds the answer so far, so leaving the thread to look something up doesn't lose it.
    let model: ThreadModel
    @State private var busy = false
    @State private var error: String?
    @FocusState private var typing: Bool
    @Environment(\.dynamicTypeSize) private var typeSize

    struct Draft: Equatable {
        var picked: [String] = []
        var other = ""
        /// A choice was tapped after typing: the text is kept, but the choice is the answer.
        var otherSetAside = false
        var isAnswered: Bool { !picked.isEmpty || !other.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }

    struct Progress: Equatable {
        var index = 0
        var drafts: [String: Draft] = [:]
    }

    private var progress: Progress {
        get { model.answersInProgress[approval.id] ?? Progress() }
        nonmutating set { model.answersInProgress[approval.id] = newValue }
    }
    private var index: Int {
        get { progress.index }
        nonmutating set { progress.index = newValue }
    }
    private var drafts: [String: Draft] {
        get { progress.drafts }
        nonmutating set { progress.drafts = newValue }
    }

    /// Question id to the chosen labels and any typed answer, in the order the computer checks them.
    static func answers(_ questions: [AgentQuestion], _ drafts: [String: Draft]) -> [String: [String]] {
        Dictionary(uniqueKeysWithValues: questions.map { question in
            let draft = drafts[question.id] ?? Draft()
            let other = draft.other.trimmingCharacters(in: .whitespacesAndNewlines)
            let values = question.multiSelect ? draft.picked + (other.isEmpty ? [] : [other])
                : other.isEmpty || (draft.otherSetAside && !draft.picked.isEmpty) ? Array(draft.picked.prefix(1)) : [other]
            return (question.id, values)
        })
    }

    private var questions: [AgentQuestion] { approval.questions }

    var body: some View {
        let questions = questions
        if questions.indices.contains(index) {
            let question = questions[index]
            VStack(alignment: .leading, spacing: 12) {
                header(question, count: questions.count)
                Text(question.question)
                    .font(.headline)
                    .foregroundStyle(Color.textPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if !question.options.isEmpty { options(question) }
                if question.allowOther { otherField(question) }
                if let error {
                    Text(error).font(.footnote).foregroundStyle(Color.failure)
                }
                footer(question: question, last: index == questions.count - 1)
            }
            .decisionCard()
            .accessibilityElement(children: .contain)
            .onChange(of: approval.id) { error = nil }
        }
    }

    private var answerable: Bool { runIsLive && workspace.mayControl && !busy }

    private func header(_ question: AgentQuestion, count: Int) -> some View {
        HStack(spacing: 6) {
            Image(systemName: "questionmark.bubble")
                .foregroundStyle(runIsLive ? Color.attention : Color.textMuted)
                .accessibilityHidden(true)
            Text(approval.agentName.map { String(localized: "\($0) asks") } ?? String(localized: "The agent asks"))
            if let tag = question.header { Text(verbatim: "· \(tag)").lineLimit(1) }
            Spacer(minLength: 0)
            if count > 1 {
                Text("\(index + 1) of \(count)").monospacedDigit()
            }
        }
        .font(.subheadline)
        .foregroundStyle(Color.textMuted)
    }

    private func options(_ question: AgentQuestion) -> some View {
        let draft = drafts[question.id] ?? Draft()
        return VStack(spacing: 6) {
            ForEach(question.options, id: \.label) { option in
                let selected = draft.picked.contains(option.label)
                Button { toggle(option.label, in: question) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: question.multiSelect ? (selected ? "checkmark.square.fill" : "square")
                                                               : (selected ? "largecircle.fill.circle" : "circle"))
                            .foregroundStyle(selected ? Color.textPrimary : Color.textTertiary)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(option.label).font(.body.weight(.medium)).foregroundStyle(Color.textPrimary)
                            if let detail = option.description {
                                Text(detail).font(.footnote).foregroundStyle(Color.textMuted)
                            }
                        }
                        .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(selected ? Color.subtleStrong : Color.subtle, in: .rect(cornerRadius: 12, style: .continuous))
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .disabled(!answerable)
                .accessibilityAddTraits(selected ? .isSelected : [])
            }
        }
    }

    @ViewBuilder private func otherField(_ question: AgentQuestion) -> some View {
        let prompt = question.options.isEmpty
            ? (question.secret ? String(localized: "Type the answer; it isn't kept in the conversation") : String(localized: "Type your answer"))
            : String(localized: "Or type your own answer")
        let text = Binding<String>(
            get: { drafts[question.id]?.other ?? "" },
            set: { value in
                error = nil
                var draft = drafts[question.id] ?? Draft()
                draft.other = value
                draft.otherSetAside = false
                // A typed answer replaces a single choice.
                if !question.multiSelect, !value.trimmingCharacters(in: .whitespaces).isEmpty { draft.picked = [] }
                drafts[question.id] = draft
            })
        Group {
            if question.secret {
                SecureField(prompt, text: text, prompt: Text(prompt).foregroundStyle(Color.textTertiary))
            } else {
                TextField(prompt, text: text, prompt: Text(prompt).foregroundStyle(Color.textTertiary), axis: .vertical).lineLimit(1...5)
            }
        }
        .focused($typing)
        .textInputAutocapitalization(question.secret ? .never : .sentences)
        .autocorrectionDisabled(question.secret)
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color.subtle, in: .rect(cornerRadius: 12, style: .continuous))
        .disabled(!answerable)
    }

    @ViewBuilder private func footer(question: AgentQuestion, last: Bool) -> some View {
        if !runIsLive {
            Label("This turn ended before it was answered.", systemImage: "clock.badge.xmark")
                .font(.footnote).foregroundStyle(Color.textMuted)
        } else if !workspace.mayControl {
            Label("Answer this on your computer. This device can read but not answer.", systemImage: "eye")
                .font(.footnote).foregroundStyle(Color.textMuted)
        } else {
            let layout = typeSize >= .xxLarge ? AnyLayout(VStackLayout(spacing: 8)) : AnyLayout(HStackLayout(spacing: 10))
            VStack(alignment: .leading, spacing: 8) {
                layout {
                    if index > 0 {
                        Button { error = nil; index -= 1 } label: {
                            Image(systemName: "chevron.backward")
                                .font(.body.weight(.semibold))
                                .foregroundStyle(Color.textSecondary)
                                .frame(width: 44, height: 44)
                                .background(Color.subtle, in: .capsule)
                                .overlay(Capsule().strokeBorder(Color.hairline, lineWidth: 0.5))
                                .contentShape(.capsule)
                        }
                        .buttonStyle(.plain)
                        .disabled(busy)
                        .accessibilityLabel(Text("Back"))
                    }
                    DecisionButton(title: "Don't answer", busy: false, prominent: false) { decline() }
                        .disabled(busy || !workspace.canControl)
                        .accessibilityHint(Text("The agent continues with its own judgement."))
                    DecisionButton(title: last ? "Send answer" : "Next", busy: busy, prominent: true) { advance(question: question, last: last) }
                        .disabled(busy || (last && !workspace.canControl))
                }
                if !workspace.canControl {
                    Label("Waiting for your computer…", systemImage: "bolt.horizontal").font(.footnote).foregroundStyle(Color.textMuted)
                }
            }
        }
    }

    private func toggle(_ label: String, in question: AgentQuestion) {
        Haptics.selection()
        error = nil
        var draft = drafts[question.id] ?? Draft()
        if question.multiSelect {
            if let at = draft.picked.firstIndex(of: label) { draft.picked.remove(at: at) } else { draft.picked.append(label) }
        } else {
            draft.picked = [label]
            draft.otherSetAside = true
        }
        drafts[question.id] = draft
    }

    private func advance(question: AgentQuestion, last: Bool) {
        guard drafts[question.id]?.isAnswered == true else {
            error = String(localized: "Choose an answer, or type one.")
            return
        }
        typing = false
        error = nil
        if last { submit() } else { index += 1 }
    }

    private func submit() {
        if let missing = questions.firstIndex(where: { drafts[$0.id]?.isAnswered != true }) {
            index = missing
            error = String(localized: "Answer this question to continue.")
            return
        }
        busy = true
        Haptics.tap()
        Task {
            defer { busy = false }
            do {
                try await workspace.answer(approval, Self.answers(questions, drafts))
                Haptics.success()
            } catch {
                self.error = error.localizedDescription
                Haptics.warning()
            }
        }
    }

    private func decline() {
        busy = true
        Task {
            defer { busy = false }
            do {
                try await workspace.resolve(approval, .deny)
            } catch {
                self.error = error.localizedDescription
                Haptics.warning()
            }
        }
    }
}
