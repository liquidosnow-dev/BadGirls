/// Storage adapter contract. Implementations must be swappable with zero
/// disk side effects: the in-memory driver powers isolated tests, the Drift
/// driver powers production persistence. Presentation code never sees either.
abstract class StorageAdapter {
  Future<void> write(String key, List<int> bytes);
  Future<List<int>?> read(String key);
  Future<void> delete(String key);
  Future<List<String>> keys(String prefix);
}

/// Zero-disk, process-local driver for isolated unit tests and CI.
class InMemoryStorageAdapter implements StorageAdapter {
  final Map<String, List<int>> _store = {};

  @override
  Future<void> write(String key, List<int> bytes) async {
    _store[key] = List<int>.from(bytes);
  }

  @override
  Future<List<int>?> read(String key) async {
    final v = _store[key];
    return v == null ? null : List<int>.from(v);
  }

  @override
  Future<void> delete(String key) async => _store.remove(key);

  @override
  Future<List<String>> keys(String prefix) async =>
      _store.keys.where((k) => k.startsWith(prefix)).toList(growable: false);

  void wipe() => _store.clear();
}
