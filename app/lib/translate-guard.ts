/**
 * Keeps React pages alive when the browser translates them.
 *
 * Guest pages are Thai and the root layout says so, which is what makes
 * Chrome and Safari offer foreign guests a translation — and they take it.
 * Google Translate then swaps text nodes for <font> wrappers behind React's
 * back. The next time React updates that part of the page it asks the old
 * parent to remove or insert next to a node that has moved, the DOM throws
 * "Failed to execute 'removeChild' on 'Node'" (or 'insertBefore'), and the
 * whole page falls over to the error screen. /stay logged this six times in a
 * week before this existed.
 *
 * Blocking translation (translate="no") would end the crash and leave the
 * guest with a page they cannot read, so instead the two DOM calls are made
 * forgiving:
 *
 * - removeChild of a node that is no longer ours removes it from wherever it
 *   now lives, or does nothing if the translator already detached it.
 * - insertBefore next to a node that has moved inserts before whichever of
 *   our direct children now contains it, or appends if none does — so new
 *   content still shows up, in roughly the right place.
 *
 * Calls that would have succeeded go straight to the originals. Kept as a
 * string because it has to run as an inline <script> in <head>, before React
 * touches the DOM; see app/layout.tsx.
 */
export const TRANSLATE_GUARD = `(function () {
  if (typeof Node !== 'function' || !Node.prototype || Node.prototype.__sannTranslateGuard) return;
  var proto = Node.prototype;
  var removeChild = proto.removeChild;
  var insertBefore = proto.insertBefore;
  proto.__sannTranslateGuard = true;

  proto.removeChild = function (child) {
    if (child && child.parentNode !== this) {
      if (child.parentNode) return removeChild.call(child.parentNode, child);
      return child;
    }
    return removeChild.apply(this, arguments);
  };

  proto.insertBefore = function (node, ref) {
    if (ref && ref.parentNode !== this) {
      var anchor = ref;
      while (anchor && anchor.parentNode !== this) anchor = anchor.parentNode;
      return insertBefore.call(this, node, anchor || null);
    }
    return insertBefore.apply(this, arguments);
  };
})();`
