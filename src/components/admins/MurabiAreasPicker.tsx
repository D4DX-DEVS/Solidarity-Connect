import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { MAX_MURABI_AREAS } from "@/lib/adminKinds";
import { groupsAPI } from "@/utils/api";

/** One area of a district as GET /groups/areas returns it. */
export interface DistrictArea {
  group: string;
  name: string;
  code?: string;
  murabi: { _id: string; name: string; phone?: string } | null;
}

interface MurabiAreasPickerProps {
  district: string;
  /** Selected anchor group ids, in order — the first is the account's main area. */
  value: string[];
  onChange: (ids: string[]) => void;
  /** The Murabi being edited: their own areas are not "taken". */
  editingUserId?: string;
}

const districtAreasQueryKey = (district: string) => ["district-areas", district] as const;

/** Areas of the district, multi-select (1..MAX). Areas another Murabi holds are disabled and name them. */
export function MurabiAreasPicker({ district, value, onChange, editingUserId }: MurabiAreasPickerProps) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    queryKey: districtAreasQueryKey(district),
    queryFn: async () => ((await groupsAPI.getDistrictAreas({ district })).data || []) as DistrictArea[],
    enabled: Boolean(district),
  });
  const areas = query.data ?? [];
  const takenBy = (area: DistrictArea) => (area.murabi && area.murabi._id !== editingUserId ? area.murabi.name : null);
  const full = value.length >= MAX_MURABI_AREAS;

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((v) => v !== id) : full ? value : [...value, id]);
  };

  const nameOf = (id: string) => areas.find((a) => a.group === id)?.name ?? "Area";

  return (
    <div className="space-y-2">
      <Label htmlFor="murabi-areas">Areas * <span className="font-normal text-muted-foreground">({value.length}/{MAX_MURABI_AREAS})</span></Label>
      {query.isPending ? (
        <Skeleton className="h-11 w-full rounded-md" />
      ) : query.isError ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 p-2 text-sm text-destructive">
          Couldn't load the areas.
          <Button type="button" variant="outline" size="sm" onClick={() => query.refetch()}>Retry</Button>
        </div>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id="murabi-areas"
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              className="h-11 w-full justify-between font-normal"
            >
              <span className="truncate">
                {value.length === 0 ? "Select areas" : `${value.length} area${value.length > 1 ? "s" : ""} selected`}
              </span>
              <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
            <Command>
              <CommandInput placeholder="Search area..." />
              <CommandList>
                <CommandEmpty>No area found.</CommandEmpty>
                <CommandGroup>
                  {areas.map((area) => {
                    const selected = value.includes(area.group);
                    const holder = takenBy(area);
                    const disabled = Boolean(holder) || (full && !selected);
                    return (
                      <CommandItem
                        key={area.group}
                        value={area.name}
                        disabled={disabled}
                        onSelect={() => toggle(area.group)}
                        className="flex items-center gap-2"
                      >
                        <Check className={`size-4 shrink-0 ${selected ? "opacity-100" : "opacity-0"}`} />
                        <span className="min-w-0 flex-1 truncate">{area.name}</span>
                        {holder ? <span className="shrink-0 text-xs text-muted-foreground">Murabi: {holder}</span> : null}
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      )}
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((id, i) => (
            <Badge key={id} variant="secondary" className="gap-1 pr-1">
              {nameOf(id)}{i === 0 ? <span className="text-[10px] font-normal text-muted-foreground">main</span> : null}
              <button
                type="button"
                aria-label={`Remove ${nameOf(id)}`}
                className="rounded-full p-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => toggle(id)}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        One Murabi per area. Up to {MAX_MURABI_AREAS} areas, all in this district.
      </p>
    </div>
  );
}
