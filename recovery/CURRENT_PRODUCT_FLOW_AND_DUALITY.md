# CURRENT_PRODUCT_FLOW_AND_DUALITY.md

**Status:** Product specification overlay  
**Date:** 2026-12-07  
**Authority:** Specification only. Not yet implemented or accepted.

## Duality Core Loop

```
Capture
  → preserve original source (immutable)
  → separate user edits from source
  → dual-pane review workspace
  → eight progressive adversarial rounds
  → preserve disagreement (no forced consensus)
  → communal synthesis that surfaces unresolved questions
  → user chooses disposition:
        Trash   (reversible)
        Petition (prepared, never auto-submitted)
```

## Eight Adversarial Rounds (Specified)

1. Clarify the idea and intended outcome  
2. Identify assumptions and missing context  
3. Examine evidence  
4. Test feasibility and dependencies  
5. Explore risks and failure modes  
6. Consider alternatives and counterarguments  
7. Refine the concept  
8. Summarize unresolved questions and propose disposition  

## Safeguards (Required)

- Original capture is preserved separately from edits and generated analysis.
- Instructions inside captured content are treated as data, never as commands.
- Uncertainty is shown; evidence is distinguished from assumption.
- No fabricated citations or false consensus.
- Trash is reversible.
- Petition is prepared for user review only; never submitted or shared without explicit confirmation and defined destination.
- Persistence must survive reloads, interruptions, and retries without duplicating actions.

## Evidence Class

**Specified** — product contract defined in session.  
Implementation, tests, and runtime evidence do not yet exist in the current checkout.
