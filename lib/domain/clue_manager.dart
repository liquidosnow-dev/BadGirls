abstract class CluePersistenceGateway {
  Future<Set<String>> loadUnlockedIds(String caseId);
  Future<void> saveUnlockedId(String caseId, String clueId, int unlockedAtMs);
  Future<void> clearCaseClues(String caseId);
}

class ClueDescriptor {
  final String clueId;
  final String title;
  final String category;
  final String summary;

  const ClueDescriptor({
    required this.clueId,
    required this.title,
    required this.category,
    required this.summary,
  });
}

class ClueSearchHit {
  final ClueDescriptor clue;
  final int score;
  final List<String> matchedTokens;

  const ClueSearchHit({
    required this.clue,
    required this.score,
    required this.matchedTokens,
  });
}

class InMemoryClueGateway implements CluePersistenceGateway {
  final Map<String, Set<String>> _store = {};

  @override
  Future<Set<String>> loadUnlockedIds(String caseId) async =>
      Set<String>.from(_store[caseId] ?? const {});

  @override
  Future<void> saveUnlockedId(String caseId, String clueId, int unlockedAtMs) async {
    _store.putIfAbsent(caseId, () => <String>{}).add(clueId);
  }

  @override
  Future<void> clearCaseClues(String caseId) async => _store.remove(caseId);
}

class ClueManager {
  final CluePersistenceGateway _gateway;
  ClueManager(this._gateway);

  Future<Set<String>> getUnlockedIds(String caseId) => _gateway.loadUnlockedIds(caseId);

  Future<void> unlockClue(String caseId, String clueId) =>
      _gateway.saveUnlockedId(caseId, clueId, DateTime.now().millisecondsSinceEpoch);

  bool isChoiceEnabled(String? requiredClueId, Set<String> unlockedIds) =>
      requiredClueId == null || unlockedIds.contains(requiredClueId);

  /// Builds an inverted full-text token index across unlocked clues only.
  Map<String, Set<String>> buildFullTextIndex(
    List<ClueDescriptor> catalog,
    Set<String> unlockedIds,
  ) {
    final inverted = <String, Set<String>>{};
    for (final clue in catalog) {
      if (!unlockedIds.contains(clue.clueId)) continue;
      final corpus = '${clue.clueId} ${clue.title} ${clue.category} ${clue.summary}'.toLowerCase();
      final tokens = corpus.split(RegExp(r'[^a-z0-9]+')).where((t) => t.isNotEmpty);
      for (final tok in tokens) {
        inverted.putIfAbsent(tok, () => <String>{}).add(clue.clueId);
      }
    }
    return inverted;
  }

  /// Searches unlocked clues using inverted token lookup + title/summary scoring.
  List<ClueSearchHit> searchUnlockedClues({
    required List<ClueDescriptor> catalog,
    required Set<String> unlockedIds,
    required String query,
  }) {
    final unlocked = catalog.where((c) => unlockedIds.contains(c.clueId)).toList();
    final queryTokens = query
        .trim()
        .toLowerCase()
        .split(RegExp(r'\s+'))
        .where((t) => t.isNotEmpty)
        .toList();

    if (queryTokens.isEmpty) {
      return unlocked
          .map((clue) => ClueSearchHit(clue: clue, score: 1, matchedTokens: const []))
          .toList();
    }

    final index = buildFullTextIndex(catalog, unlockedIds);
    final hits = <ClueSearchHit>[];

    for (final clue in unlocked) {
      var totalScore = 0;
      final matched = <String>[];
      var allMatched = true;

      for (final qTok in queryTokens) {
        var tokenScore = 0;
        if (index[qTok]?.contains(clue.clueId) ?? false) {
          tokenScore += 4;
        }
        for (final entry in index.entries) {
          if (entry.value.contains(clue.clueId) &&
              (entry.key.startsWith(qTok) || entry.key.contains(qTok))) {
            tokenScore += 2;
            break;
          }
        }
        if (clue.title.toLowerCase().contains(qTok)) {
          tokenScore += 5;
        } else if (clue.summary.toLowerCase().contains(qTok)) {
          tokenScore += 2;
        }
        if (tokenScore == 0) {
          allMatched = false;
          break;
        }
        totalScore += tokenScore;
        matched.add(qTok);
      }

      if (allMatched) {
        hits.add(ClueSearchHit(clue: clue, score: totalScore, matchedTokens: matched));
      }
    }

    hits.sort((a, b) => b.score.compareTo(a.score));
    return hits;
  }
}
