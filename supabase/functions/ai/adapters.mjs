// Provider adapters. Each takes {model, action, input, signal} and returns {result, usage}.
// It throws an error with billed=false only when the provider certainly did not charge.
// Phase 3 has the simulated adapter only. A real adapter needs an approved budget and an API key.
export async function simulated({model, action, input}) {
  const text = input.text ?? '';
  return {
    result: {
      simulated: true,
      action,
      text: {el: 'ΠΡΟΣΟΜΟΙΩΣΗ. Δεν έγινε αναγνώριση, εκτίμηση ή έλεγχος γνησιότητας.',
        en: 'SIMULATION. No identification, valuation or authenticity check was made.'},
      confidence: 'none',
    },
    usage: {input_tokens: Math.min(Math.ceil(text.length / 3) + 200, model.max_input_tokens), output_tokens: 120, images: input.images ?? 0},
  };
}
