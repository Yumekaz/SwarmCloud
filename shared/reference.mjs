export const kernelRef = "sha256:1b38aed1dc6c6b2af13830d6539e9f93a1507f53bbeb329e809f5765fd6b0568";
export const kernelArgs = ["tsp", "brute"];
export const kernelInputText = [[0, 0], [8, 3], [1, 7], [6, 8], [3, 5], [10, 6], [4, 2], [2, 10], [9, 10], [5, 0]]
  .map(([x, y], i) => [x, y, "city-" + i].join(",")).join("\n");
export const expectedDistance = 38.57884543092374;
