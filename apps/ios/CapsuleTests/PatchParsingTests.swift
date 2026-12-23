import Testing
@testable import Capsule

@Suite("Patch parsing")
struct PatchParsingTests {
    @Test func contentThatLooksLikeAHeaderStaysContent() throws {
        let file = try #require(UnifiedDiff.parse("""
        diff --git a/query.sql b/query.sql
        --- a/query.sql
        +++ b/query.sql
        @@ -1,3 +1,3 @@
        --- old comment
        +++ counter
        -index on name
         select 1
        +new file here
        """).files.first)
        #expect(file.path == "query.sql")
        #expect(file.status == nil)
        #expect(file.lines.map(\.kind) == [.hunk, .removed, .added, .removed, .context, .added])
        #expect(file.lines[1].text == "-- old comment")
        #expect(file.lines[2].text == "++ counter")
        #expect(file.added == 2)
        #expect(file.removed == 2)
        #expect(file.lines[4].oldNumber == 3)
        #expect(file.lines[4].newNumber == 2)
    }

    @Test func aNameWithSpacesDropsGitsTrailingTab() {
        let diff = UnifiedDiff.parse("diff --git a/my notes.md b/my notes.md\n--- a/my notes.md\t\n+++ b/my notes.md\t\n@@ -1 +1 @@\n-a\n+b")
        #expect(diff.files.map(\.path) == ["my notes.md"])
    }

    @Test func quotedNamesAreDecoded() {
        let diff = UnifiedDiff.parse(#"""
        diff --git "a/caf\303\251 \"new\".txt" "b/caf\303\251 \"new\".txt"
        --- "a/caf\303\251 \"new\".txt"
        +++ "b/caf\303\251 \"new\".txt"
        @@ -1 +1 @@
        -a
        +b
        """#)
        #expect(diff.files.map(\.path) == ["café \"new\".txt"])
    }

    @Test func filesWithoutAPatchTakeTheirNameFromTheHeader() {
        let diff = UnifiedDiff.parse(#"""
        diff --git a/a b/c.png b/a b/c.png
        Binary files a/a b/c.png and b/a b/c.png differ
        diff --git "a/\303\251.png" "b/\303\251.png"
        Binary files differ
        diff --git a/old name.txt b/new name.txt
        similarity index 100%
        rename from old name.txt
        rename to new name.txt
        """#)
        #expect(diff.files.map(\.path) == ["a b/c.png", "é.png", "new name.txt"])
        #expect(diff.files.map(\.isBinary) == [true, true, false])
        #expect(diff.files[2].oldPath == "old name.txt")
        #expect(diff.files[2].status == .renamed)
    }

    @Test func aDeletedFileKeepsItsName() {
        let diff = UnifiedDiff.parse("diff --git a/x b/y.txt b/x b/y.txt\ndeleted file mode 100644\n--- a/x b/y.txt\t\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone")
        #expect(diff.files.first?.path == "x b/y.txt")
        #expect(diff.files.first?.status == .deleted)
    }

    @Test func windowsLineEndingsStillSplit() {
        let diff = UnifiedDiff.parse("diff --git a/w.txt b/w.txt\n--- a/w.txt\n+++ b/w.txt\n@@ -1,2 +1,2 @@\n one\r\n-two\r\n+three\r\n")
        #expect(diff.files.first?.lines.map(\.text) == ["@@ -1,2 +1,2 @@", "one", "two", "three"])
    }
}
