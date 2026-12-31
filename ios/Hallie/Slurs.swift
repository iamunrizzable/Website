import Foundation

/// Hallie may cuss. She never uses a slur: this runs on everything she says, and no setting turns it off.
enum Slurs {
    static let words = "\\b(?:(?:sand\\W?)?n+[i1!|]+[gq]{2,}(?:[e3]+r+|[a@4]+h?|uh|[a@4]+[sz]|[e3]r+[a-z]*|let)[sz]?|f+[a@4]+[gq]{2,}[o0i1e3]+t+[a-z]*|f[a@4]gs?|k[i1!]+k[e3]s?|sp[i1!]cs?|ch[i1!]nks?|g[o0]{2}ks?|w[e3]tb[a@4]cks?|b[e3][a@4]n[e3]rs?|p[a@4]k[i1!]s?|r[a@4]gh[e3][a@4]ds?|t[o0]w[e3]lh[e3][a@4]ds?|(?<!maine )c[o0]{2}ns?|j[a@4]ps?|tr[a@4]nn(?:y|[i1]e|[i1]es)|sh[e3]m[a@4]l[e3]s?|(?<!van )d[y]kes?|(?:fuck|lib)t[a@4]rds?|r[e3]+t[a@4]+rd(?:s|ed)?|p[i1]ck[a@4]n[i1]nn(?:y|ies)|p[o0]rch monk[e3]ys?|zipperheads?|injuns?|squaws?|h[e3]{2}bs?|dag[o0](?:e?s)?|w[o0]ps?|gypp(?:ed|o|os)|redskins?|darkies|j[i1]gab[o0]{2}s?)\\b"
    static func has(_ s: String) -> Bool { s.range(of: words, options: [.regularExpression, .caseInsensitive]) != nil }
    /// "x***" where the word was.
    static func bleep(_ s: String) -> String {
        guard has(s), let find = try? NSRegularExpression(pattern: words, options: .caseInsensitive) else { return s }
        var out = s
        for m in find.matches(in: s, range: NSRange(s.startIndex..., in: s)).reversed() {
            if let r = Range(m.range, in: out) { out.replaceSubrange(r, with: "\(out[r].prefix(1))***") }
        }
        return out
    }
}
