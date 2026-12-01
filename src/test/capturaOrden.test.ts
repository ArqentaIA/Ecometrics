import { describe, expect, it } from "vitest";
import { frecuenciaPorMaterial, ordenarPorFrecuencia } from "@/lib/capturaOrden";

describe("orden de materiales en Captura", () => {
  const lista = ["ACERO", "ALUMINIO", "CARTON", "PET", "VIDRIO"];
  const id = (s: string) => s;

  it("pone primero los materiales más frecuentes del cliente y conserva el resto en su orden", () => {
    const freq = frecuenciaPorMaterial(["PET", "CARTON", "PET", "PET", "CARTON"]);
    const { orden, frecuentes } = ordenarPorFrecuencia(lista, id, freq);
    expect(orden).toEqual(["PET", "CARTON", "ACERO", "ALUMINIO", "VIDRIO"]);
    expect([...frecuentes]).toEqual(["PET", "CARTON"]);
  });

  it("sin historial del cliente la lista no cambia", () => {
    const { orden, frecuentes } = ordenarPorFrecuencia(lista, id, {});
    expect(orden).toEqual(lista);
    expect(frecuentes.size).toBe(0);
  });

  it("nunca pierde ni duplica materiales y respeta el máximo de frecuentes", () => {
    const freq = { ACERO: 1, ALUMINIO: 2, CARTON: 3, PET: 4, VIDRIO: 5 };
    const { orden, frecuentes } = ordenarPorFrecuencia(lista, id, freq, 2);
    expect(orden).toEqual(["VIDRIO", "PET", "ACERO", "ALUMINIO", "CARTON"]);
    expect(frecuentes.size).toBe(2);
  });
});
