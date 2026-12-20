# GCC Windows Configuration Catalog Schema

Every tweak in the catalog MUST be a typed, declarative record—never an arbitrary PowerShell/CMD string from the UI.

```json
{
  "id": "gaming.power.ultimate_performance",
  "name": "Ultimate Performance Power Plan",
  "category": "power",
  "lifecycle": "persistent_optimization",
  "risk_level": "low",
  "requires_admin": true,
  "requires_reboot": false,
  "reversible": true,
  "prerequisites": {
    "min_windows_build": 19041
  },
  "operations": [
    {
      "type": "power_plan",
      "action": "set_active",
      "scheme_guid": "e9a42b02-d5df-448d-aa00-03f14749eb61"
    }
  ],
  "verify": {
    "type": "power_plan_active",
    "expected_guid": "e9a42b02-d5df-448d-aa00-03f14749eb61"
  }
}
```

## Supported Typed Operations
- `registry_value`: `{ hive, path, name, value_type, data }` (snapshot captures prior `data` or `absent`)
- `service_startup`: `{ service_name, startup_type }` (`Automatic`, `Manual`, `Disabled`, `DelayedAuto`)
- `power_plan`: `{ action, scheme_guid }`
- `winget_package`: `{ package_id, action }` (`install`, `uninstall`)
- `scheduled_task`: `{ task_path, enabled }`
